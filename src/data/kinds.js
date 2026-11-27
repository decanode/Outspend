// The user's choices about money kinds, per payment and per payee.
import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col } from './util'
import { updateTransaction, rowsForRule } from './transactions'
import { ensureCashPocket } from './cash'
import { createRule, updateRule, fetchRules } from './rules'
import { KIND, choosableKinds, isPassRow, effectiveKind, ruleKindFor, categoryAllowed, gainProblem } from '../services/MoneyKind'
import { suggestPattern } from '../services/RuleEngine'
import { subOf } from '../constants/categories'

/** A reversal of a cash withdrawal follows what the user says about the withdrawal. */
const followReversals = async (tx, kind) => {
  const reversals = await col('transactions')
    .query(Q.where('linked_transaction_id', tx.id), Q.where('to_account_id', Q.notEq(null))).fetch()
  for (const r of reversals) {
    let patch = { kind: null, kind_source: null, transfer: kind === KIND.CASH ? 'USER' : 'NOT' }
    if (kind === KIND.TRANSFER || kind === KIND.INVEST) patch = { kind, kind_source: 'USER', transfer: r.transfer }
    await updateTransaction(r, patch)
  }
}

/**
 * Set what one payment counts as. The choice wins over detection, payee rules and re-imports.
 * kind null = decide automatically again. Choosing CASH moves the money into the cash pocket.
 * Call afterChange() afterwards. Returns { ok } or { ok: false, reason: 'not_allowed' }.
 */
export const setKind = async (tx, kind) => {
  if (isPassRow(tx)) return { ok: false, reason: 'pass_row' }
  if (kind !== null && !choosableKinds(tx).includes(kind)) return { ok: false, reason: 'not_allowed' }
  const patch = { kind, kind_source: kind ? 'USER' : null }
  // The profit part belongs to the investment answer; another answer drops it.
  if (kind !== KIND.INVEST && tx.gain_amount) patch.gain_amount = null
  if (kind === KIND.CASH && !tx.to_account_id && !tx.currency) {
    patch.to_account_id = (await ensureCashPocket((tx.timestamp || Date.now()) - 1)).id
  }
  const wasWithdrawal = !!tx.to_account_id && tx.type === 'DEBIT'
  await updateTransaction(tx, patch)
  if (wasWithdrawal && kind) await followReversals(tx, kind)
  return { ok: true }
}

/**
 * Investment money coming back: `gain` of it is profit (income), the rest the user's own money.
 * Stores the payment as an investment, as the user's choice. 0 or null: no profit part.
 * Checked and written in one writer, so a passing-through link cannot take the same money.
 * Returns { ok } or { ok: false, reason: 'pass_row' | 'not_allowed' | 'foreign' | 'amount' |
 * 'too_big' (more than the payment) | 'passing' (more than is left beside the passing-through part) }.
 * Call afterChange() afterwards.
 */
export const setInvestReturn = (tx, gain) => database.write(async () => {
  const row = (await col('transactions').query(Q.where('id', tx.id)).fetch())[0]
  if (!row || isPassRow(row)) return { ok: false, reason: 'pass_row' }
  const value = gain || 0
  const problem = gainProblem(row, value)
  if (problem) return { ok: false, reason: problem }
  await row.update(r => {
    r.kind = KIND.INVEST
    r.kind_source = 'USER'
    r.gain_amount = value > 0 ? value : null
    r.updated_at = Date.now()
  })
  return { ok: true }
})

const samePattern = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()

/**
 * What "also change earlier payments" would touch for this payee and kind. The payment itself is not
 * counted. Returns { matching, kindChanges } as counts, or null when the payee cannot be remembered.
 * Writes nothing.
 */
export const previewPayeeUsual = async (tx, kind) => {
  const pattern = isPassRow(tx) ? null : suggestPattern(tx)
  if (!pattern) return null
  const existing = (await fetchRules()).find(r => samePattern(r.pattern, pattern))
  const rule = { id: existing ? existing.id : null, pattern, kind: kind === KIND.CASH ? null : kind }
  const others = (await rowsForRule(rule)).filter(t => t.id !== tx.id)
  const kindChanges = others.filter(t => {
    const next = ruleKindFor(rule.kind, t)
    return !!next && next !== effectiveKind(t)
  }).length
  return { matching: others.length, kindChanges }
}

/**
 * "This payee is usually ...": apply a kind and/or category to this payment and, with `remember`,
 * save it for the payee. Earlier payments change only with `applyToPast` (show previewRule first).
 * Fields left undefined are not changed. Returns { ok, ruleId, updated }.
 */
export const setPayeeUsual = async (tx, { kind, category, sub = null, merchant = null, remember = false, applyToPast = false } = {}) => {
  if (isPassRow(tx)) return { ok: false, reason: 'pass_row' }
  if (kind && !choosableKinds(tx).includes(kind)) return { ok: false, reason: 'not_allowed' }
  if (kind !== undefined) await setKind(tx, kind)
  // A category from the other side (spending on income, or the reverse) is left out, not stored.
  if (category !== undefined && !categoryAllowed(tx, category)) category = undefined
  if (category !== undefined) await updateTransaction(tx, { category, category_sub: subOf(category, sub) })
  const pattern = remember ? suggestPattern(tx) : null
  if (!pattern) return { ok: true, ruleId: null, updated: 0 }

  const fields = { mapped_merchant: (merchant || tx.merchant || pattern).trim() }
  if (kind !== undefined) fields.kind = kind === KIND.CASH ? null : kind
  if (category !== undefined) Object.assign(fields, { category, category_sub: subOf(category, sub) })
  // A change of category only never writes the payee's saved kind onto earlier payments.
  const options = { applyToPast, applyKindToPast: applyToPast && kind !== undefined }
  const existing = (await fetchRules()).find(r => samePattern(r.pattern, pattern))
  if (existing) return { ok: true, ruleId: existing.id, updated: await updateRule(existing, fields, options) }
  const { rule, updated } = await createRule({ pattern, ...fields }, options)
  return { ok: true, ruleId: rule.id, updated }
}

/** What a payment counts as now, following the payment it refunds. */
export const kindOf = async (tx) => {
  const linked = tx.linked_transaction_id
    ? (await col('transactions').query(Q.where('id', tx.linked_transaction_id)).fetch())[0] : null
  return effectiveKind(tx, linked)
}
