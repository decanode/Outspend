// N5: data for the monthly story cards, plus the like-for-like total comparison used by it and
// by Insights. Cards without data are left out. No wording or formatted money here.

import { spendEntries, aggregateSpend, incomeTotal } from './Analytics'
import { shiftPeriod, isCurrentPeriod } from './Insights'
import { UNCATEGORIZED } from '../constants/categories'
import { noSpendStats } from './NoSpend'
import { dayNumber, addDays, firstCapturedDay, isPartialPeriod, normName, isKnownMerchant } from './DayMath'

const HOUSING = 'Housing'
const BEST_DAY_MIN_DAYS = 3

/**
 * Spending in `period` against the one before it. While the period is running, only the same
 * number of days of the previous one are used ("less than this time last month").
 * comparison: 'same_days' | 'full_period' | null; when null, `reason` says why:
 * 'partial_history' (capture started after the earlier period did) or 'no_previous_spend'.
 */
export const comparePeriod = (txs, period, now = Date.now()) => {
  const total = aggregateSpend(txs, period.start, period.end).total
  const inProgress = isCurrentPeriod(period, now)
  const none = (reason) => ({ total, inProgress, previousTotal: null, delta: null, deltaPct: null, comparison: null, reason, previousPeriod: null })
  const prev = shiftPeriod(period, -1)
  if (isPartialPeriod(prev, firstCapturedDay(txs, now))) return none('partial_history')
  let cut = prev.end
  let comparison = 'full_period'
  if (inProgress) {
    const sameDays = addDays(prev.start, dayNumber(now) - dayNumber(period.start) + 1)
    if (sameDays < prev.end) { cut = sameDays; comparison = 'same_days' }
  }
  const previousTotal = aggregateSpend(txs, prev.start, cut).total
  if (!(previousTotal > 0)) return none('no_previous_spend')
  const delta = total - previousTotal
  return {
    total, inProgress, previousTotal, delta,
    deltaPct: Math.round((delta / previousTotal) * 100),
    comparison, reason: null,
    previousPeriod: { mode: prev.mode, start: prev.start, end: prev.end },
  }
}

// The top category; when that is Housing (usually rent) the next one says more.
const categoryCard = (spend) => {
  const known = spend.categories.filter(c => c.name !== UNCATEGORIZED)
  if (!known.length) return null
  const afterHousing = known[0].name === HOUSING && known.length > 1
  const pick = known[afterHousing ? 1 : 0]
  return {
    type: 'category',
    name: pick.name,
    amount: pick.amount,
    sharePct: Math.min(100, Math.round((pick.amount / spend.total) * 100)),
    after: afterHousing ? HOUSING : null,
  }
}

const merchantCard = (txs, period) => {
  const map = new Map()
  for (const e of spendEntries(txs, period.start, period.end)) {
    if (!isKnownMerchant(e.merchant) || e.category === HOUSING) continue
    const key = normName(e.merchant)
    const row = map.get(key) || { name: e.merchant, amount: 0, count: 0 }
    row.amount += e.amount
    if (e.amount > 0) row.count++
    map.set(key, row)
  }
  const top = [...map.values()].filter(r => r.amount > 0).sort((a, b) => b.amount - a.amount)[0]
  return top ? { type: 'merchant', ...top } : null
}

// No-spend days when there are any, otherwise the lightest finished day.
const dayCard = (txs, period, now) => {
  const stats = noSpendStats(txs, { start: period.start, end: period.end, now })
  if (stats.noSpendDays > 0) {
    return { type: 'no_spend', noSpendDays: stats.noSpendDays, countedDays: stats.countedDays, bestStreak: stats.bestStreak }
  }
  if (stats.countedDays < BEST_DAY_MIN_DAYS) return null
  let best = null
  for (let i = 0, day = stats.from; i < stats.countedDays; i++, day = addDays(day, 1)) {
    const amount = aggregateSpend(txs, day, addDays(day, 1)).total
    if (!best || amount < best.amount) best = { type: 'best_day', date: day, amount, countedDays: stats.countedDays }
  }
  return best
}

/**
 * txs: all plain transactions. period: the month, pay cycle (or week) being told.
 * Returns { period, inProgress, partialPeriod, cards }, cards in display order:
 *   { type: 'total', total, inProgress, previousTotal, delta, deltaPct, comparison, reason, previousPeriod }
 *   { type: 'category', name, amount, sharePct, after: 'Housing' | null }
 *   { type: 'merchant', name, amount, count }
 *   { type: 'no_spend', noSpendDays, countedDays, bestStreak } or { type: 'best_day', date, amount, countedDays }
 *   { type: 'savings', income, spent, saved, savedPct }   only when something was saved
 * A period with no spending gives no cards.
 */
export const buildStory = (txs, period, { now = Date.now() } = {}) => {
  const inProgress = isCurrentPeriod(period, now)
  const partialPeriod = isPartialPeriod(period, firstCapturedDay(txs, now))
  const spend = aggregateSpend(txs, period.start, period.end)
  const result = { period: { mode: period.mode, start: period.start, end: period.end }, inProgress, partialPeriod, cards: [] }
  if (!(spend.total > 0)) return result

  const cards = [
    { type: 'total', ...comparePeriod(txs, period, now) },
    categoryCard(spend),
    merchantCard(txs, period),
    dayCard(txs, period, now),
  ]
  const income = incomeTotal(txs, period.start, period.end)
  // With part of the period missing, spending is too low and "saved" would be overstated.
  if (!partialPeriod && income > spend.total) {
    const saved = income - spend.total
    cards.push({ type: 'savings', income, spent: spend.total, saved, savedPct: Math.round((saved / income) * 100) })
  }
  result.cards = cards.filter(Boolean)
  return result
}
