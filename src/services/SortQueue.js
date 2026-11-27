// What the Sort screen shows, and in which order. Pure: plain objects in, plain data out.
import { keywordCategory, UNKNOWN_VENDOR } from './RuleEngine'
import { isKnownCategory, categoryInfo, isIncomeValue, INCOME_CATEGORIES } from '../constants/categories'
import { takesIncomeCategory } from './MoneyKind'

const DAY = 86400000
const DEFAULTS = ['Food & Dining', 'Transport', 'Shopping']
const INCOME_DEFAULTS = INCOME_CATEGORIES.map(c => c.name)

/**
 * Cards to sort, newest first: possible double payments (both rows still there), then payments
 * waiting for a name. A row that is both gets two cards, the "is it a double?" one first.
 * Returns [{ key, kind: 'duplicate' | 'name', id, originalId? }].
 */
export const buildSortQueue = (txs) => {
  const live = txs.filter(t => !t.is_deleted).sort((a, b) => b.timestamp - a.timestamp)
  const ids = new Set(live.map(t => t.id))
  const duplicates = live
    .filter(t => t.dup_state === 'SUSPECT' && ids.has(t.dup_of))
    .map(t => ({ key: `dup:${t.id}`, kind: 'duplicate', id: t.id, originalId: t.dup_of }))
  const unnamed = live.filter(t => t.needs_review).map(t => ({ key: `name:${t.id}`, kind: 'name', id: t.id }))
  return [...duplicates, ...unnamed]
}

/** How many different payments are waiting, and what kind of waiting it is. */
export const sortSummary = (queue) => ({
  count: new Set(queue.map(c => c.id)).size,
  unnamed: queue.filter(c => c.kind === 'name').length,
  duplicates: queue.filter(c => c.kind === 'duplicate').length,
})

/**
 * The `n` categories most likely for an unnamed payment: a keyword in its message first, then
 * what you used for recent payments with a similar amount and the same way of paying.
 */
export const likelyCategories = (tx, history, now = Date.now(), n = 3) => {
  const merchant = tx.merchant === UNKNOWN_VENDOR ? '' : tx.merchant
  const income = takesIncomeCategory(tx) // income and spending choices never mix (N15)
  const hint = income ? null : keywordCategory(`${merchant || ''} ${tx.raw_text || ''}`)
  const scores = new Map()
  for (const t of history) {
    if (t.id === tx.id || t.is_deleted || t.needs_review || t.type !== tx.type || !isKnownCategory(t.category) || isIncomeValue(t.category) !== income) continue
    if (now - t.timestamp > 180 * DAY) continue
    let score = 1
    if (tx.payment_mode && t.payment_mode === tx.payment_mode) score += 1
    if (t.amount >= tx.amount * 0.7 && t.amount <= tx.amount * 1.4) score += 2
    scores.set(t.category, (scores.get(t.category) || 0) + score)
  }
  const used = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  return [...new Set([hint, ...used, ...(income ? INCOME_DEFAULTS : DEFAULTS)].filter(c => c && !categoryInfo(c).hidden))].slice(0, n)
}
