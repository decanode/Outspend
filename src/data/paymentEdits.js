// Saving one change from the payment screen, and putting back exactly what was there (Undo).
import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain } from './util'
import { fetchSplitsFor } from './splits'
import { amountAgainstSplit, hasShare } from '../services/PaymentScreen'
import { isPassRow } from '../services/MoneyKind'

/**
 * Write an editor's patch (services/PaymentScreen.editPatch). A new amount keeps other people's split
 * parts and moves your share; it is refused when their parts would be larger than the payment.
 * Returns { ok } or { ok: false, reason: 'pass_row' | 'split' | 'parts', others }.
 */
export const savePaymentPatch = (tx, patch) => database.write(async () => {
  if (isPassRow(tx)) return { ok: false, reason: 'pass_row' }
  const next = { ...patch }
  if ('amount' in next || 'type' in next) {
    const splits = (await fetchSplitsFor(tx.id)).map(toPlain)
    if (next.type && next.type !== 'DEBIT' && (hasShare(tx) || splits.length)) return { ok: false, reason: 'split' }
    if ('amount' in next) {
      const checked = amountAgainstSplit(toPlain(tx), splits, next.amount)
      if (!checked.ok) return { ok: false, reason: 'parts', others: checked.others }
      if (checked.share !== undefined) next.my_share = checked.share
    }
  }
  if (Object.keys(next).length) {
    await tx.update(t => { Object.assign(t, next); t.updated_at = Date.now() })
  }
  return { ok: true }
})

// pass_amount is worked out again from the records after every change, so it is never put back by hand.
const IGNORED = ['id', '_status', '_changed', 'updated_at', 'created_at', 'pass_amount']
const SPLIT_COLUMNS = ['transaction_id', 'person', 'amount', 'is_settled', 'settled_at', 'created_at']

const value = (row, key) => row[key] ?? null
const pick = (row, keys) => Object.fromEntries(keys.map(k => [k, value(row, k)]))
const splitList = async (id) => (await fetchSplitsFor(id))
  .map(s => ({ id: s.id, ...pick(s, SPLIT_COLUMNS) }))
  .sort((a, b) => (a.id < b.id ? -1 : 1))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** The payment, reversals that follow it, its split rows, and what else exists that a change may touch. */
const snapshot = async (id) => {
  const rows = await col('transactions').query(Q.or(
    Q.where('id', id),
    Q.and(Q.where('linked_transaction_id', id), Q.where('to_account_id', Q.notEq(null))),
  )).fetch()
  const paired = await col('transactions').query(Q.where('transfer', 'AUTO')).fetch()
  return {
    rows: new Map(rows.map(r => [r.id, { ...toPlain(r) }])),
    splits: await splitList(id),
    paired: new Set(paired.map(r => r.id)),
    accounts: await col('accounts').query().fetchCount(),
  }
}

const failed = (result) => result === false || !!(result && result.ok === false)

/**
 * Run one change and the housekeeping after it (`settle`, normally afterChange), and note what changed.
 * Returns { result, undo }. undo is null when nothing was saved, or when the change made something that
 * cannot be taken back this way (a new cash pocket account): show no Undo then.
 */
export const trackEdit = async (tx, write, settle = async () => {}) => {
  const before = await snapshot(tx.id)
  const result = await write()
  if (failed(result)) return { result, undo: null }
  await settle()
  const after = await snapshot(tx.id)
  if (after.accounts !== before.accounts) return { result, undo: null }

  const rows = []
  for (const [id, old] of before.rows) {
    const now = after.rows.get(id)
    if (!now) continue
    const keys = Object.keys(now).filter(k => !IGNORED.includes(k) && value(old, k) !== value(now, k))
    if (!keys.length && old.updated_at === now.updated_at) continue
    rows.push({ id, before: pick(old, keys), after: pick(now, keys), updatedBefore: old.updated_at, updatedAfter: now.updated_at })
  }
  // The housekeeping may have paired another payment with the changed one: that pairing goes back too.
  for (const id of after.paired) {
    if (!before.paired.has(id) && !before.rows.has(id)) rows.push({ id, before: { transfer: null }, after: { transfer: 'AUTO' } })
  }
  const splits = same(before.splits, after.splits) ? null : { before: before.splits, after: after.splits }
  return { result, undo: rows.length || splits ? { txId: tx.id, rows, splits } : null }
}

/**
 * Put back what trackEdit noted, in one write, only while it is all still as that change left it.
 * Returns { ok } or { ok: false, reason: 'changed' }. Call afterChange() afterwards.
 */
export const undoEdit = ({ txId, rows, splits }) => database.write(async () => {
  const found = await col('transactions').query(Q.where('id', Q.oneOf(rows.map(r => r.id)))).fetch()
  const models = new Map(found.map(m => [m.id, m]))
  const untouched = rows.every(r => {
    const model = models.get(r.id)
    return !!model && Object.keys(r.after).every(k => value(model, k) === r.after[k])
  })
  if (!untouched || (splits && !same(await splitList(txId), splits.after))) return { ok: false, reason: 'changed' }

  const ops = rows.map(entry => models.get(entry.id).prepareUpdate(m => {
    Object.assign(m, entry.before)
    // The old time comes back only if nothing else was written since.
    m.updated_at = entry.updatedAfter !== undefined && m.updated_at === entry.updatedAfter ? entry.updatedBefore : Date.now()
  }))
  if (splits) {
    const current = new Map((await fetchSplitsFor(txId)).map(s => [s.id, s]))
    for (const [id, model] of current) {
      if (!splits.before.some(s => s.id === id)) ops.push(model.prepareDestroyPermanently())
    }
    for (const { id, ...fields } of splits.before) {
      const model = current.get(id)
      if (!model) ops.push(col('splits').prepareCreate(s => { s._raw.id = id; Object.assign(s, fields) }))
      else if (!same(pick(model, SPLIT_COLUMNS), fields)) ops.push(model.prepareUpdate(s => { Object.assign(s, fields) }))
    }
  }
  await database.batch(...ops)
  return { ok: true }
})
