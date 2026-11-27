// Review of old payments against the merchant list. Nothing changes until the user applies chosen
// items; the last applies can be undone exactly, also after a restart. Call afterChange() after
// applyReview and undoReview.
import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain } from './util'
import { fetchRules } from './rules'
import { suggestionFor, suggestionPatch } from '../services/MerchantSuggest'

// The undo journal lives in the database's own key-value table (no schema change), so erasing the
// database erases it too. It holds ids, kinds, categories and times only. Keys: 16 characters at most.
const UNDO_KEY = 'review_undo'
const MAX_UNDOS = 10
const COLUMNS = ['kind', 'kind_source', 'category', 'category_sub']

const readJournal = async () => (await database.localStorage.get(UNDO_KEY)) || []
const writeJournal = (batches) => database.localStorage.set(UNDO_KEY, batches)
const rowsById = async (ids) => {
  const rows = ids.length ? await col('transactions').query(Q.where('id', Q.oneOf(ids))).fetch() : []
  return new Map(rows.map(r => [r.id, r]))
}

/**
 * Proposed changes for stored payments, newest first. Writes nothing and preselects nothing.
 * Each item: { id, row, current, proposed, confidence, reason, displayName }.
 */
export const listReview = async () => {
  const [rows, rules] = await Promise.all([
    col('transactions').query(Q.where('is_deleted', false), Q.where('type', 'DEBIT'), Q.sortBy('timestamp', Q.desc)).fetch(),
    fetchRules(),
  ])
  return rows.map(model => {
    const row = toPlain(model)
    const found = suggestionFor(row, { rules })
    return found ? { id: row.id, row, ...found } : null
  }).filter(Boolean)
}

const sameProposal = (a, b) => ['kind', 'category', 'sub'].every(k => a[k] === b[k])

/**
 * Apply the items the user chose (as listReview gave them) in one write. An item whose payment has
 * changed since, so that the same proposal no longer holds, is skipped. An accepted kind is stored
 * as the user's choice. Returns { applied, skipped }.
 */
export const applyReview = async (items) => {
  const chosen = new Map((items || []).map(i => [i.id, i]))
  if (!chosen.size) return { applied: 0, skipped: 0 }
  const rules = await fetchRules()
  return database.write(async () => {
    const models = await rowsById([...chosen.keys()])
    const now = Date.now()
    const changes = []
    for (const [id, item] of chosen) {
      const model = models.get(id)
      const found = model && suggestionFor(toPlain(model), { rules })
      if (!found || !sameProposal(found.proposed, item.proposed)) continue
      const after = suggestionPatch(found, 'USER')
      const before = Object.fromEntries(Object.keys(after).map(k => [k, model[k] ?? null]))
      changes.push({ model, entry: { id, before, after, updatedBefore: model.updated_at } })
    }
    if (changes.length) {
      // The journal is saved first: if it cannot be, nothing changes. If the batch then never
      // happens, no row matches the journal and undo leaves everything alone.
      const journal = await readJournal()
      await writeJournal([...journal, { appliedAt: now, rows: changes.map(c => c.entry) }].slice(-MAX_UNDOS))
      try {
        await database.batch(...changes.map(({ model, entry }) => model.prepareUpdate(r => {
          Object.assign(r, entry.after)
          r.updated_at = now
        })))
      } catch (e) {
        await writeJournal(journal)
        throw e
      }
    }
    return { applied: changes.length, skipped: chosen.size - changes.length }
  })
}

/** A row can be taken back only while every column the review wrote still holds that value. */
const untouched = (model, entry) =>
  !!model && COLUMNS.every(k => !(k in entry.after) || (model[k] ?? null) === entry.after[k])

/** The newest apply that can still be undone: { appliedAt, count } or null. Writes nothing. */
export const reviewUndoInfo = async () => {
  const journal = await readJournal()
  for (let i = journal.length - 1; i >= 0; i--) {
    const models = await rowsById(journal[i].rows.map(r => r.id))
    const count = journal[i].rows.filter(r => untouched(models.get(r.id), r)).length
    if (count) return { appliedAt: journal[i].appliedAt, count }
  }
  return null
}

/**
 * Take back the newest apply in one write. A payment whose reviewed columns were changed since
 * keeps the newer values. Returns { restored, skipped }.
 */
export const undoReview = () => database.write(async () => {
  const journal = await readJournal()
  while (journal.length) {
    const { appliedAt, rows } = journal.pop()
    const models = await rowsById(rows.map(r => r.id))
    const back = rows.filter(r => untouched(models.get(r.id), r))
    if (!back.length) continue // nothing left of this one: try the apply before it
    const now = Date.now()
    await database.batch(...back.map(entry => {
      const model = models.get(entry.id)
      return model.prepareUpdate(r => {
        Object.assign(r, entry.before)
        // The old time comes back only if nothing else was edited since.
        r.updated_at = r.updated_at === appliedAt ? entry.updatedBefore : now
      })
    }))
    // Saved after the rows: a repeat would find nothing matching.
    await writeJournal(journal)
    return { restored: back.length, skipped: rows.length - back.length }
  }
  await writeJournal(journal)
  return { restored: 0, skipped: 0 }
})
