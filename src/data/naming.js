import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col } from './util'
import { updateTransaction } from './transactions'
import { createRule } from './rules'
import { setKind } from './kinds'
import { keywordCategory, suggestPattern, UNKNOWN_VENDOR } from '../services/RuleEngine'
import { isPassRow, categoryAllowed } from '../services/MoneyKind'
import { subOf } from '../constants/categories'

// The columns naming can change, either directly or through the rule it saves.
const NAMED_FIELDS = ['merchant', 'category', 'category_sub', 'needs_review', 'merchant_rule_id']
const namedFields = (t) => Object.fromEntries(NAMED_FIELDS.map(f => [f, t[f] ?? null]))

// What choosing a kind can change, on the payment and on the reversals of a cash withdrawal.
const KIND_FIELDS = ['kind', 'kind_source', 'transfer', 'to_account_id', 'gain_amount']
const kindFields = (t) => Object.fromEntries(KIND_FIELDS.map(f => [f, t[f] ?? null]))

/** Apply the chosen kind to the named payment and add what it changed to the undo rows. */
const applyKind = async (tx, kind, undo) => {
  const reversals = await col('transactions').query(Q.where('linked_transaction_id', tx.id)).fetch()
  const before = [tx, ...reversals].map(t => ({ id: t.id, fields: kindFields(t) }))
  if (!(await setKind(tx, kind)).ok) return
  for (const entry of before) {
    const row = undo.rows.find(r => r.id === entry.id)
    if (row) Object.assign(row.fields, entry.fields)
    else undo.rows.push(entry)
  }
}

/**
 * The user told us who an unrecognised payment was to. Save a rule when we have a
 * stable pattern (so future payments are recognised and past ones fixed), otherwise
 * just fix this one transaction. Optional: a food sub-type, what the payment was (`kind`), and
 * `rememberKind` to keep that kind on the new rule for future payments.
 * Returns { updated, undo }; pass `undo` to undoNaming.
 */
export const nameUnknownTransactionWithUndo = async (tx, merchant, category = null, { sub = null, kind = null, rememberKind = false } = {}) => {
  const name = (merchant || '').trim()
  if (!name || isPassRow(tx)) return { updated: 0, undo: null }
  // The category must fit what the payment will count as once the chosen kind is applied.
  const after = {
    type: tx.type, raw_text: tx.raw_text, transfer: tx.transfer, to_account_id: tx.to_account_id, kind: kind || tx.kind,
  }
  const wanted = category || keywordCategory(name)
  const cat = categoryAllowed(after, wanted) ? wanted : null
  const categorySub = subOf(cat, sub)
  // A rule leaves a category alone that does not fit yet, so set it again once the kind is stored.
  const fillCategory = async () => {
    if (cat && tx.category !== cat && categoryAllowed(tx, cat)) {
      await updateTransaction(tx, { category: cat, category_sub: categorySub })
    }
  }
  const pattern = suggestPattern(tx)
  if (!pattern) {
    const undo = { ruleId: null, rows: [{ id: tx.id, fields: namedFields(tx) }] }
    await updateTransaction(tx, { merchant: name, category: cat, category_sub: categorySub, needs_review: false })
    if (kind) await applyKind(tx, kind, undo)
    return { updated: 1, undo }
  }
  const live = await col('transactions').query(Q.where('is_deleted', false)).fetch()
  const before = new Map(live.map(t => [t.id, namedFields(t)]))
  const { rule, updated } = await createRule({
    pattern, mapped_merchant: name, category: cat, category_sub: categorySub, kind: rememberKind ? kind : null,
  })
  const changed = await col('transactions').query(Q.where('merchant_rule_id', rule.id)).fetch()
  const rows = changed.filter(t => before.has(t.id)).map(t => ({ id: t.id, fields: before.get(t.id) }))
  const undo = { ruleId: rule.id, rows }
  if (kind) {
    await applyKind(tx, kind, undo)
    await fillCategory()
  }
  return { updated, undo }
}

/** Same without the undo data. Returns how many transactions were updated. */
export const nameUnknownTransaction = async (tx, merchant, category = null) =>
  (await nameUnknownTransactionWithUndo(tx, merchant, category)).updated

/**
 * Take a naming back in one write: every changed row gets its old values and the rule it created
 * is removed. A payment captured after the naming only ever had the rule's name (its message text
 * is still saved), so it goes back to waiting for a name.
 */
export const undoNaming = async (undo) => {
  if (!undo) return
  const old = new Map(undo.rows.map(r => [r.id, r.fields]))
  const tagged = undo.ruleId ? await col('transactions').query(Q.where('merchant_rule_id', undo.ruleId)).fetch() : []
  const ids = [...new Set([...old.keys(), ...tagged.map(t => t.id)])]
  const rows = await col('transactions').query(Q.where('id', Q.oneOf(ids))).fetch()
  const rules = undo.ruleId ? await col('merchant_rules').query(Q.where('id', undo.ruleId)).fetch() : []
  const now = Date.now()
  await database.write(() =>
    database.batch(
      ...rows.map(t => t.prepareUpdate(r => {
        Object.assign(r, old.get(t.id) || { merchant: UNKNOWN_VENDOR, category: null, needs_review: true, merchant_rule_id: null })
        r.updated_at = now
      })),
      ...rules.map(r => r.prepareDestroyPermanently())
    )
  )
}

/** Same, by id (used by the notification reply, where we only have the id). */
export const nameTransactionById = async (id, merchant, category = null) => {
  let tx
  try {
    tx = await col('transactions').find(id)
  } catch {
    return 0 // deleted since the notification was sent
  }
  return nameUnknownTransaction(tx, merchant, category)
}
