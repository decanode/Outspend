import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain, watch } from './util'
import { findStoredDuplicates } from '../services/DuplicateGuard'
import { KIND, choosableKinds, effectiveKind, isPassRow } from '../services/MoneyKind'

const txs = () => col('transactions')
const byId = async (id) => {
  if (!id) return null
  try { return await txs().find(id) } catch { return null }
}

const flagged = () => txs().query(Q.where('is_deleted', false), Q.where('dup_state', 'SUSPECT'), Q.sortBy('timestamp', Q.desc))

/** Rows flagged at capture as possibly repeating another payment. Both are still counted. */
export const observeSuspectedDuplicates = () => watch(flagged())

const splitIdSet = async () => new Set((await col('splits').query().fetch()).map(s => s.transaction_id))

const pairOf = (duplicate, original, strong, splitIds) => ({
  duplicate,
  original,
  strong,
  duplicateHasUserData: splitIds.has(duplicate.id) || !!duplicate.notes || !!duplicate.receipt_path || !!duplicate.tags,
})

/** Flagged pairs whose two payments both still exist: [{ duplicate, original, strong, duplicateHasUserData }]. */
export const listSuspectedDuplicates = async () => {
  const rows = await flagged().fetch()
  const splitIds = await splitIdSet()
  const out = []
  for (const d of rows) {
    const original = await byId(d.dup_of)
    if (original && !original.is_deleted && !isPassRow(d) && !isPassRow(original)) out.push(pairOf(d, original, false, splitIds))
  }
  return out
}

/** Pairs in saved history that were never judged. Listing changes nothing. */
export const listOldDuplicateCandidates = async () => {
  const rows = await txs().query(Q.where('is_deleted', false)).fetch()
  const models = new Map(rows.map(r => [r.id, r]))
  const splitIds = await splitIdSet()
  return findStoredDuplicates(rows.map(toPlain).filter(t => !isPassRow(t)))
    .map(p => pairOf(models.get(p.duplicateId), models.get(p.originalId), p.strong, splitIds))
}

/** Second messages that are hidden (by the guard or by the user): [{ duplicate, original }]. */
export const listMergedDuplicates = async () => {
  const rows = await txs().query(Q.where('dup_state', 'MERGED'), Q.sortBy('timestamp', Q.desc)).fetch()
  return Promise.all(rows.map(async d => ({ duplicate: d, original: await byId(d.dup_of) })))
}

const touch = (model, fields) => model.prepareUpdate(r => { Object.assign(r, fields); r.updated_at = Date.now() })

/**
 * "Same payment": hide `hideId` and keep `keepId`. The hidden row stays saved, so importing its
 * message again does nothing. Refunds pointing at it move to the kept payment.
 * Returns { ok } or { ok: false, reason: 'missing' | 'has_splits' }.
 */
export const mergeDuplicate = async (hideId, keepId) => {
  const [hide, keep] = await Promise.all([byId(hideId), byId(keepId)])
  if (!hide || !keep || hide.id === keep.id || hide.is_deleted || keep.is_deleted) return { ok: false, reason: 'missing' }
  if (isPassRow(hide) || isPassRow(keep)) return { ok: false, reason: 'pass_row' }
  // A link on the hidden payment moves to the kept one, which therefore must not be a cash move.
  if (hide.pass_amount > 0 && effectiveKind(keep) === KIND.CASH) return { ok: false, reason: 'passing' }
  if ((await col('splits').query(Q.where('transaction_id', hide.id)).fetchCount()) > 0) return { ok: false, reason: 'has_splits' }
  const pointing = await txs().query(Q.or(Q.where('linked_transaction_id', hide.id), Q.where('dup_of', hide.id))).fetch()
  const changes = new Map()
  const change = (model, fields) => changes.set(model, { ...changes.get(model), ...fields })
  change(hide, { is_deleted: true, dup_state: 'MERGED', dup_of: keep.id })
  // A kind the user chose on the hidden row moves to the kept one, unless the user chose there too.
  const offered = hide.pass_amount > 0 ? choosableKinds(keep).filter(k => k !== KIND.CASH) : choosableKinds(keep)
  if (hide.kind_source === 'USER' && keep.kind_source !== 'USER' && offered.includes(hide.kind)) {
    change(keep, { kind: hide.kind, kind_source: 'USER', gain_amount: hide.gain_amount ?? null })
  }
  if (keep.dup_of === hide.id) change(keep, { dup_state: 'KEPT', dup_of: null })
  for (const row of pointing) {
    if (row.id === keep.id) continue
    if (row.linked_transaction_id === hide.id) change(row, { linked_transaction_id: keep.id })
    if (row.dup_of === hide.id) change(row, { dup_of: keep.id })
  }
  await database.write(() => database.batch(...[...changes].map(([m, f]) => touch(m, f))))
  return { ok: true }
}

const MERGE_FIELDS = ['is_deleted', 'dup_state', 'dup_of', 'linked_transaction_id', 'kind', 'kind_source', 'gain_amount']

/**
 * mergeDuplicate that can be taken back exactly: the row is flagged again and moved links return.
 * Returns the mergeDuplicate result, plus `undo` for undoMerge when it worked.
 */
export const mergeDuplicateWithUndo = async (hideId, keepId) => {
  const rows = await txs().query(Q.or(
    Q.where('id', Q.oneOf([hideId, keepId])), Q.where('linked_transaction_id', hideId), Q.where('dup_of', hideId)
  )).fetch()
  const undo = rows.map(r => ({ id: r.id, fields: Object.fromEntries(MERGE_FIELDS.map(f => [f, r[f] ?? null])) }))
  const result = await mergeDuplicate(hideId, keepId)
  return result.ok ? { ...result, undo } : result
}

export const undoMerge = async (undo) => {
  const old = new Map((undo || []).map(r => [r.id, r.fields]))
  const rows = await txs().query(Q.where('id', Q.oneOf([...old.keys()]))).fetch()
  await database.write(() => database.batch(...rows.map(r => touch(r, old.get(r.id)))))
}

const decide = async (id, fields) => {
  const row = await byId(id)
  if (!row) return { ok: false, reason: 'missing' }
  if (isPassRow(row)) return { ok: false, reason: 'pass_row' }
  await database.write(() => database.batch(touch(row, fields)))
  return { ok: true }
}

/** "Two real payments": never ask about this one again. `otherId` is needed only for old-history pairs. */
export const keepBothPayments = (duplicateId, otherId = null) =>
  decide(duplicateId, otherId ? { dup_state: 'KEPT', dup_of: otherId } : { dup_state: 'KEPT' })

/** Undo "same payment" (also an automatic merge): count it again and remember it is separate. */
export const unmergeDuplicate = (duplicateId) => decide(duplicateId, { is_deleted: false, dup_state: 'KEPT' })

/** Undo "two real payments": flag it for review again. */
export const reopenDuplicate = (duplicateId) => decide(duplicateId, { dup_state: 'SUSPECT' })
