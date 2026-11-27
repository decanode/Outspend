import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain, watch } from './util'
import { findRule } from '../services/RuleEngine'
import { effectiveKind, ruleKindFor, isPassRow, categoryAllowed } from '../services/MoneyKind'
import { subOf, setCategoryDefs } from '../constants/categories'

const live = Q.where('is_deleted', false)

export const observeLiveTransactions = () =>
  watch(col('transactions').query(live, Q.sortBy('timestamp', Q.desc)))

export const observeRecentTransactions = (n = 5) =>
  watch(col('transactions').query(live, Q.sortBy('timestamp', Q.desc), Q.take(n)))

export const observeNeedsReview = () =>
  watch(col('transactions').query(live, Q.where('needs_review', true), Q.sortBy('timestamp', Q.desc)))

export const fetchLiveTransactions = async () => (await col('transactions').query(live).fetch()).map(toPlain)

export const fetchTransactionsBetween = async (start, end) =>
  (await col('transactions').query(live, Q.where('timestamp', Q.between(start, end - 1))).fetch()).map(toPlain)

export const fetchAllTransactionsRaw = () => col('transactions').query().fetch()

export const createTransaction = (fields) =>
  database.write(() =>
    col('transactions').create(tx => {
      const now = Date.now()
      tx.amount = fields.amount
      tx.merchant = fields.merchant || 'Unknown Vendor'
      tx.type = fields.type || 'DEBIT'
      tx.timestamp = fields.timestamp || now
      tx.category = fields.category || null
      tx.source = fields.source || 'MANUAL'
      tx.raw_text = fields.raw_text || null
      tx.external_id = fields.external_id || null
      tx.needs_review = !!fields.needs_review
      tx.is_deleted = false
      tx.account_id = fields.account_id || null
      tx.card_id = fields.card_id || null
      tx.notes = fields.notes || null
      tx.tags = fields.tags || null
      tx.transfer = fields.transfer || null
      tx.currency = fields.currency || null
      tx.payment_mode = fields.payment_mode || null
      tx.to_account_id = fields.to_account_id || null
      tx.kind = fields.kind || null
      tx.kind_source = fields.kind ? 'USER' : null
      tx.category_sub = subOf(fields.category, fields.category_sub)
      tx.created_at = now
      tx.updated_at = now
    })
  )

export const updateTransaction = (tx, patch) =>
  database.write(() =>
    tx.update(t => {
      Object.assign(t, patch)
      t.updated_at = Date.now()
    })
  )

export const softDeleteTransaction = (tx) => updateTransaction(tx, { is_deleted: true })
export const restoreTransaction = (tx) => updateTransaction(tx, { is_deleted: false })
export const attachReceipt = (tx, path) => updateTransaction(tx, { receipt_path: path })

/** The stored payments a rule would change: it matches them and no other rule has settled them. */
export const rowsForRule = async (rule) => {
  const all = await col('transactions').query(live).fetch()
  return all.filter(t => {
    if (isPassRow(t)) return false // made by N10: never renamed or re-sorted
    if (t.merchant_rule_id && t.merchant_rule_id !== rule.id) return false
    return findRule([rule], { merchant: t.merchant, raw_text: t.raw_text }) !== null
  })
}

/** What applying a rule to earlier payments would do: { matching, kindChanges: [rows] }. Writes nothing. */
export const previewRule = async (rule) => {
  const matching = await rowsForRule(rule)
  const kindChanges = matching.filter(t => {
    const kind = ruleKindFor(rule.kind, t)
    return !!kind && kind !== effectiveKind(t)
  })
  return { matching: matching.length, kindChanges }
}

/**
 * Apply a saved merchant rule to every stored transaction it matches that has
 * not already been settled by another rule. The rule's usual kind is written only with
 * applyKind, and never over the user's own choice. Returns the number updated.
 */
export const applyRuleToExisting = async (rule, { applyKind = false } = {}) => {
  const matching = await rowsForRule(rule)
  if (!matching.length) return 0
  const now = Date.now()
  await database.write(() =>
    database.batch(
      ...matching.map(t =>
        t.prepareUpdate(r => {
          r.merchant = rule.mapped_merchant || r.merchant
          const kind = applyKind ? ruleKindFor(rule.kind, r) : null
          if (kind) {
            r.kind = kind
            r.kind_source = 'RULE'
          }
          // After the kind: an income category reaches only income, a spending one never does.
          if (rule.category && categoryAllowed(r, rule.category)) {
            r.category = rule.category
            r.category_sub = subOf(rule.category, rule.category_sub)
          }
          r.needs_review = false
          r.merchant_rule_id = rule.id
          r.updated_at = now
        })
      )
    )
  )
  return matching.length
}

export const wipeAllData = async () => {
  await database.write(() => database.unsafeResetDatabase())
  setCategoryDefs([])
}
