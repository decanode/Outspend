import { isForeignCurrency } from '../regions'
import { parseDateInput, toDateInput } from '../utils/format'

const DAY = 24 * 60 * 60 * 1000

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

const median = (nums) => {
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export const subscriptionKey = (merchant, cycle) => `${norm(merchant)}:${cycle}`

const lastDayOf = (y, m) => new Date(y, m + 1, 0).getDate()

// A bill on the 31st falls on a shorter month's last day. The stored date must still remember the 31st,
// without a new database column: a shortened date carries it in its seconds (59) and milliseconds
// (900 + day). Nobody sees those, and the mark only counts on the last day of a month.
const MARK_SECOND = 59
const MARK_BASE = 900

/** The day of the month a bill is really due on, which a short month may have moved earlier. */
export const intendedDay = (ts) => {
  const d = new Date(ts)
  const day = d.getDate()
  const marked = d.getMilliseconds() - MARK_BASE
  const shortened = d.getSeconds() === MARK_SECOND && marked > day && marked <= 31 &&
    day === lastDayOf(d.getFullYear(), d.getMonth())
  return shortened ? marked : day
}

/** One billing cycle later, on the intended day or the month's last day when it is shorter. */
export const addCycle = (ts, cycle, anchor = intendedDay(ts)) => {
  const d = new Date(ts)
  const month = d.getMonth() + (cycle === 'YEARLY' ? 12 : 1)
  const day = Math.min(anchor, lastDayOf(d.getFullYear(), month))
  d.setFullYear(d.getFullYear(), month, day)
  if (day < anchor) d.setSeconds(MARK_SECOND, MARK_BASE + anchor)
  return d.getTime()
}

/** When the latest charge was on a short month's last day, an earlier month-end charge shows the real day. */
const chargeDay = (charges) => {
  const monthEnd = (d) => d.getDate() === lastDayOf(d.getFullYear(), d.getMonth())
  const dates = charges.map(t => new Date(t.timestamp))
  const last = dates[dates.length - 1]
  if (!monthEnd(last)) return last.getDate()
  return Math.max(last.getDate(), ...dates.filter(monthEnd).map(d => d.getDate()))
}

/**
 * The billing date to save from the subscription form. An unchanged date keeps the stored moment, so
 * editing a name or amount does not forget the intended day. A new date is the user's new day.
 */
export const pickedBillingDate = (typed, subscription, base) =>
  subscription && typed === toDateInput(subscription.next_billing_date)
    ? subscription.next_billing_date
    : parseDateInput(typed, base)

/** Move a billing date forward until it is in the future. */
export const rollForward = (ts, cycle, now = Date.now()) => {
  let next = ts
  let guard = 0
  while (next <= now && guard++ < 600) next = addCycle(next, cycle)
  return next
}

/**
 * Find recurring debits: same merchant, amounts within +/-5% of the median,
 * and gaps of roughly a month or a year. Needs at least two charges.
 */
export const detectSubscriptions = (txs, { existing = [], dismissed = [], now = Date.now() } = {}) => {
  const groups = new Map()
  for (const t of txs) {
    if (t.is_deleted || t.type !== 'DEBIT' || isForeignCurrency(t) || t.to_account_id ||!t.merchant || t.merchant === 'Unknown Vendor') continue // to_account_id: a cash withdrawal is not a bill
    const k = norm(t.merchant)
    if (!k) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }

  const known = new Set(existing.map(s => norm(s.merchant || s.name)))
  const out = []

  for (const [k, list] of groups) {
    if (list.length < 2 || known.has(k)) continue
    const sorted = [...list].sort((a, b) => a.timestamp - b.timestamp)
    const amt = median(sorted.map(t => t.amount))
    const similar = sorted.filter(t => Math.abs(t.amount - amt) <= amt * 0.05)
    if (similar.length < 2) continue

    const gaps = []
    for (let i = 1; i < similar.length; i++) gaps.push((similar[i].timestamp - similar[i - 1].timestamp) / DAY)
    const gap = median(gaps)
    const cycle = gap >= 26 && gap <= 35 ? 'MONTHLY' : gap >= 350 && gap <= 380 ? 'YEARLY' : null
    if (!cycle) continue

    const key = subscriptionKey(similar[0].merchant, cycle)
    if (dismissed.includes(key)) continue

    const last = similar[similar.length - 1]
    // A subscription that has not charged for two cycles is probably cancelled.
    const stale = cycle === 'MONTHLY' ? 70 : 400
    if ((now - last.timestamp) / DAY > stale) continue

    out.push({
      key,
      merchant: last.merchant,
      amount: Math.round(amt * 100) / 100,
      cycle,
      lastDate: last.timestamp,
      nextDate: rollForward(addCycle(last.timestamp, cycle, chargeDay(similar)), cycle, now),
      txId: last.id,
    })
  }
  return out.sort((a, b) => b.amount - a.amount)
}
