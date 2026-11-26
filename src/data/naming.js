import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col } from './util'
import { updateTransaction } from './transactions'
import { createRule } from './rules'
import { keywordCategory, suggestPattern, UNKNOWN_VENDOR } from '../services/RuleEngine'

// The columns naming can change, either directly or through the rule it saves.
const NAMED_FIELDS = ['merchant', 'category', 'needs_review', 'merchant_rule_id']
const namedFields = (t) => Object.fromEntries(NAMED_FIELDS.map(f => [f, t[f] ?? null]))

/**
 * The user told us who an unrecognised payment was to. Save a rule when we have a
 * stable pattern (so future payments are recognised and past ones fixed), otherwise
 * just fix this one transaction. Returns { updated, undo }; pass `undo` to undoNaming.
 */
export const nameUnknownTransactionWithUndo = async (tx, merchant, category = null) => {
  const name = (merchant || '').trim()
  if (!name) return { updated: 0, undo: null }
  const cat = category || keywordCategory(name)
  const pattern = suggestPattern(tx)
  if (!pattern) {
    const rows = [{ id: tx.id, fields: namedFields(tx) }]
    await updateTransaction(tx, { merchant: name, category: cat, needs_review: false })
    return { updated: 1, undo: { ruleId: null, rows } }
  }
  const live = await col('transactions').query(Q.where('is_deleted', false)).fetch()
  const before = new Map(live.map(t => [t.id, namedFields(t)]))
  const { rule, updated } = await createRule({ pattern, mapped_merchant: name, category: cat })
  const changed = await col('transactions').query(Q.where('merchant_rule_id', rule.id)).fetch()
  const rows = changed.filter(t => before.has(t.id)).map(t => ({ id: t.id, fields: before.get(t.id) }))
  return { updated, undo: { ruleId: rule.id, rows } }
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
