// N4: leak finder. Small purchases, places you keep going back to, and subscription price rises.

import { spendEntries } from './Analytics'
import { analyzePeriod } from './Insights'
import { isOrdinaryPayment } from './MoneyKind'
import { scaled } from '../regions'
import { dayNumber, addDays, normName, isKnownMerchant } from './DayMath'

export const SMALL_MIN_COUNT = 5
export const REPEAT_MIN_COUNT = 4
export const MAX_REPEATS = 3

const STABLE_TOLERANCE = 0.02
const MIN_RISE = 0.05
const MAX_RISE = 2 // more than double is more likely a different purchase than a new price
const PRIOR_TRACKED = 2
const PRIOR_UNTRACKED = 3
const HISTORY_DAYS = 1200 // enough for three yearly charges

const isMonthlyGap = (g) => g >= 26 && g <= 35
const isYearlyGap = (g) => g >= 350 && g <= 380

// Map of normalised name -> { name (latest spelling), list }.
const groupByMerchant = (entries, nameOf) => {
  const map = new Map()
  for (const e of entries) {
    const name = nameOf(e)
    if (!isKnownMerchant(name)) continue
    const key = normName(name)
    if (!map.has(key)) map.set(key, { name, list: [] })
    const group = map.get(key)
    group.name = name
    group.list.push(e)
  }
  return map
}

/**
 * A rise is reported only for a clearly recurring charge: the earlier prices were the same,
 * every gap (up to the new charge) is monthly or every gap is yearly, with nothing else charged
 * by that merchant in between. Shops, variable bills and foreign-currency charges do not qualify.
 * Only the first charge at the new price is reported, in the period it happens.
 */
export const priceRises = (txs, period, subscriptions = []) => {
  const entries = spendEntries(txs, addDays(period.start, -HISTORY_DAYS), period.end)
    .filter(e => e.t.type === 'DEBIT' && e.t.amount > 0 && isOrdinaryPayment(e.t))
    .sort((a, b) => a.t.timestamp - b.t.timestamp)
  const tracked = new Set(
    subscriptions.filter(s => s.is_active).flatMap(s => [normName(s.merchant), normName(s.name)]).filter(Boolean)
  )
  const out = []
  for (const [key, { name, list }] of groupByMerchant(entries, e => e.t.merchant)) {
    const latest = list[list.length - 1].t
    if (latest.timestamp < period.start) continue
    const need = tracked.has(key) ? PRIOR_TRACKED : PRIOR_UNTRACKED
    if (list.length < need + 1) continue
    const recent = list.slice(-(need + 1)).map(e => e.t)
    const prior = recent.slice(0, -1).map(t => t.amount)
    const low = Math.min(...prior)
    if (Math.max(...prior) - low > low * STABLE_TOLERANCE) continue
    const gaps = recent.slice(1).map((t, i) => dayNumber(t.timestamp) - dayNumber(recent[i].timestamp))
    const cycle = gaps.every(isMonthlyGap) ? 'MONTHLY' : gaps.every(isYearlyGap) ? 'YEARLY' : null
    if (!cycle) continue
    const from = prior[prior.length - 1]
    const to = latest.amount
    const increase = Math.round((to - from) * 100) / 100
    if (to < from * (1 + MIN_RISE) - 1e-9 || to > from * MAX_RISE || increase < scaled(10)) continue
    out.push({ merchant: name, from, to, increase, pct: Math.round((increase / from) * 100), cycle, txId: latest.id, date: latest.timestamp })
  }
  return out.sort((a, b) => b.increase - a.increase)
}

/** Places paid at least REPEAT_MIN_COUNT times in the period, biggest total first. */
export const repeatMerchants = (txs, period) => {
  const entries = spendEntries(txs, period.start, period.end).filter(e => e.amount > 0 && isOrdinaryPayment(e.t))
  const out = []
  for (const { name, list } of groupByMerchant(entries, e => e.merchant).values()) {
    const total = list.reduce((s, e) => s + e.amount, 0)
    if (list.length >= REPEAT_MIN_COUNT && total >= scaled(500)) out.push({ merchant: name, count: list.length, total })
  }
  return out.sort((a, b) => b.total - a.total).slice(0, MAX_REPEATS)
}

/**
 * Returns {
 *   smallBuys: { count, total, share (percent), threshold } | null,
 *   repeats: [{ merchant, count, total }],
 *   priceRises: [{ merchant, from, to, increase, pct, cycle, txId, date }],
 *   headline: { type: 'price_rise' | 'small_buys' | 'repeat_merchant', ...data } | null,
 * }
 */
export const findLeaks = (txs, period, { subscriptions = [], now = Date.now() } = {}) => {
  const small = analyzePeriod(txs, period, now).patterns.small
  const smallBuys = small.count >= SMALL_MIN_COUNT ? { ...small } : null
  const repeats = repeatMerchants(txs, period)
  const rises = priceRises(txs, period, subscriptions)
  let headline = null
  if (rises.length) headline = { type: 'price_rise', ...rises[0] }
  else if (smallBuys) headline = { type: 'small_buys', ...smallBuys }
  else if (repeats.length) headline = { type: 'repeat_merchant', ...repeats[0] }
  return { smallBuys, repeats, priceRises: rises, headline }
}
