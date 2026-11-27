// The user's categories. Every write refreshes the in-memory list that constants/categories.js
// serves to pickers, labels and colors.
import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain, watch } from './util'
import {
  CUSTOM_COLORS, CUSTOM_ICONS, INCOME_PREFIX, categoryInfo, categoryNameError, isCatchAll, isIncomeValue,
  isKnownCategory, setCategoryDefs,
} from '../constants/categories'

export const observeCategories = () => watch(col('categories').query())

/** Run at app start, and after anything that changes the table outside this file. */
export const loadCategories = async () => {
  setCategoryDefs((await col('categories').query().fetch()).map(toPlain))
}

const rowFor = async (value) => (await col('categories').query(Q.where('value', value)).fetch())[0] || null

const prepareCategory = (fields) => col('categories').prepareCreate(r => {
  Object.assign(r, { icon: null, color_slot: 0, is_custom: false, is_hidden: false, created_at: Date.now(), ...fields })
})

/** Change one category's row, creating it for a built-in that was never changed. */
const upsert = async (value, patch) => {
  const row = await rowFor(value)
  await database.write(async () => {
    if (row) await row.update(r => Object.assign(r, patch))
    else await database.batch(prepareCategory({ value, name: value, ...patch }))
  })
  await loadCategories()
}

/** Returns { ok, value } or { ok: false, error }. */
export const addCategory = async ({ name, icon = null, colorSlot = null, income = false }) => {
  await loadCategories()
  const error = categoryNameError(name, null, income)
  if (error) return { ok: false, error }
  const clean = name.trim()
  const value = income ? `${INCOME_PREFIX}${clean}` : clean
  const count = await col('categories').query(Q.where('is_custom', true)).fetchCount()
  await database.write(() => database.batch(prepareCategory({
    value, name: clean, is_custom: true,
    icon: icon || CUSTOM_ICONS[count % CUSTOM_ICONS.length],
    color_slot: colorSlot === null ? count % CUSTOM_COLORS.length : colorSlot,
  })))
  await loadCategories()
  return { ok: true, value }
}

/** Only the label changes: payments, budgets and rules keep their stored value. */
export const renameCategory = async (value, name) => {
  await loadCategories()
  if (!isKnownCategory(value)) return { ok: false, error: 'No such category.' }
  const error = categoryNameError(name, value)
  if (error) return { ok: false, error }
  await upsert(value, { name: name.trim() })
  return { ok: true, value }
}

/** Hidden categories leave pickers; old payments keep showing them. Each side's catch-all stays. */
export const setCategoryHidden = async (value, hidden) => {
  await loadCategories()
  if (!isKnownCategory(value) || isCatchAll(value)) return { ok: false }
  await upsert(value, { is_hidden: !!hidden })
  return { ok: true }
}

const using = async (value) => Promise.all(['transactions', 'merchant_rules', 'budgets']
  .map(table => col(table).query(Q.where('category', value)).fetch()))

/** What would move if the category were deleted. */
export const categoryUsage = async (value) => {
  const [txs, rules, budgets] = await using(value)
  return { payments: txs.filter(t => !t.is_deleted).length, rules: rules.length, budgets: budgets.length, inUse: !!(txs.length || rules.length) }
}

/**
 * Delete a category the user added, in one write. If payments or rules use it, `moveTo` (the value
 * chosen by the user) receives them. Its budget is removed: another category's limit is left alone.
 * Returns { ok, moved } or { ok: false, reason: 'built_in' | 'needs_target' }.
 */
export const deleteCategory = async (value, moveTo = null) => {
  await loadCategories()
  if (!categoryInfo(value).isCustom) return { ok: false, reason: 'built_in' }
  const [txs, rules, budgets] = await using(value)
  // Deleted payments move too: restoring one must not bring the old category back.
  const validTarget = !!moveTo && moveTo !== value && isKnownCategory(moveTo) && categoryInfo(moveTo).value === moveTo &&
    isIncomeValue(moveTo) === isIncomeValue(value) // never from one side to the other
  if ((txs.length || rules.length) && !validTarget) return { ok: false, reason: 'needs_target' }
  const row = await rowFor(value)
  const now = Date.now()
  await database.write(() => database.batch(
    ...txs.map(t => t.prepareUpdate(r => { r.category = moveTo; r.category_sub = null; r.updated_at = now })),
    ...rules.map(t => t.prepareUpdate(r => { r.category = moveTo; r.category_sub = null })),
    ...budgets.map(b => b.prepareDestroyPermanently()),
    row.prepareDestroyPermanently()
  ))
  await loadCategories()
  return { ok: true, moved: txs.filter(t => !t.is_deleted).length }
}
