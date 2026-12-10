import { database } from '../db'
import { getSettings } from './Settings'
import { loadCategories } from '../data/categories'

// Tables in restore order. Rows keep their ids so links (refunds, splits, accounts) survive.
const TABLES = ['transactions', 'merchant_rules', 'credit_cards', 'subscriptions', 'accounts', 'budgets', 'goals', 'splits', 'categories', 'pass_records', 'pass_legs', 'loans', 'loan_payments', 'assets']
const SETTINGS_KEYS = ['onboardingStartDate', 'lastImportedTimestamp', 'dismissedSubscriptions', 'planGroups','region', 'currency', 'numberStyle', 'salarySource', 'salaryDismissed', 'alertsAnomaly', 'alertsBudget', 'cashPocketId', 'voyageGentle', 'voyagePreviousTier', 'voyageIncome', 'voyageSetupDone']

const rowOf = (model) => {
  const row = { id: model.id }
  for (const c of Object.keys(model.collection.schema.columns)) row[c] = model[c] === undefined ? null : model[c]
  return row
}

export const buildBackupObject = async () => {
  const tables = {}
  for (const name of TABLES) tables[name] = (await database.collections.get(name).query().fetch()).map(rowOf)
  const s = await getSettings()
  const settings = {}
  for (const k of SETTINGS_KEYS) settings[k] = s[k]
  return { format: 'outspend-backup', version: 1, createdAt: Date.now(), tables, settings }
}

export const backupCounts = (obj) => Object.fromEntries(TABLES.map(t => [t, (obj.tables[t] || []).length]))

export const validateBackup = (obj) => {
  if (!obj || obj.format !== 'outspend-backup') throw new Error('Not an Outspend backup.')
  if (obj.version !== 1) throw new Error('This backup was made by a newer version of the app.')
  if (!obj.tables || typeof obj.tables !== 'object') throw new Error('The backup is empty or damaged.')
  for (const t of TABLES) {
    const rows = obj.tables[t] || []
    if (!Array.isArray(rows) || rows.some(r => !r || typeof r.id !== 'string' || !r.id)
      || new Set(rows.map(r => r.id)).size !== rows.length) throw new Error(`The backup is damaged (${t}).`)
  }
  return obj
}

/** Only the settings a backup is meant to carry: the file must not be able to set anything else. */
export const backupSettings = (obj) =>
  Object.fromEntries(SETTINGS_KEYS.filter(k => obj.settings && obj.settings[k] !== undefined).map(k => [k, obj.settings[k]]))

/** Every receipt path any row (deleted ones too) still points at. */
export const currentReceiptPaths = async () =>
  (await database.collections.get('transactions').query().fetch()).map(r => r.receipt_path).filter(Boolean)

/**
 * Replace everything on this device with the backup. All-or-nothing.
 *
 * database.write() only queues writers; it does not roll anything back. What does is one
 * database.batch() call, which the SQLite adapter runs in a single transaction. So the
 * database is never reset: rows are updated, created and removed in that one batch, and
 * a failure (or the app being killed) leaves the old rows. WatermelonDB changes its
 * cached models while preparing, so those are put back if the batch fails.
 */
export const restoreBackupObject = async (obj) => {
  validateBackup(obj)
  await database.write(async () => {
    const tables = []
    for (const name of TABLES) {
      const collection = database.collections.get(name)
      tables.push({ name, collection, existing: await collection.query().fetch() })
    }
    // No await from here to batch(): WatermelonDB requires prepared changes to be sent at once.
    const ops = []
    const touched = []
    try {
      for (const { name, collection, existing } of tables) {
        const columns = Object.keys(collection.schema.columns)
        const fill = (record, row) => { for (const c of columns) record._setRaw(c, row[c] === undefined ? null : row[c]) }
        const old = new Map(existing.map(m => [m.id, m]))
        for (const row of obj.tables[name] || []) {
          const model = old.get(row.id)
          if (model) {
            old.delete(row.id)
            touched.push([model, { ...model._raw }])
            ops.push(model.prepareUpdate(r => fill(r, row)))
          } else {
            ops.push(collection.prepareCreate(r => { r._raw.id = row.id; fill(r, row) }))
          }
        }
        for (const model of old.values()) {
          touched.push([model, { ...model._raw }])
          ops.push(model.prepareDestroyPermanently())
        }
      }
      if (ops.length) await database.batch(ops)
    } catch (e) {
      for (const [model, raw] of touched) {
        Object.assign(model._raw, raw)
        model._preparedState = null
        model._isEditing = false
      }
      throw e
    }
  })
  await loadCategories() // an older backup has no categories: the list is then empty
  return backupCounts(obj)
}
