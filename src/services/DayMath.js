// Calendar-day helpers. Days are counted from local calendar dates, never from elapsed
// milliseconds, so 23 and 25 hour days (daylight saving) cannot shift a count.
import { isPassRow } from './MoneyKind'

const DAY = 86400000
const HALF_DAY = DAY / 2

/** A running number for the local calendar day containing `ts`. */
export const dayNumber = (ts) => {
  const d = new Date(ts)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
}

export const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }

/** Local midnight `n` calendar days after the day containing `ts`. */
export const addDays = (ts, n) => {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime()
}

/**
 * Day number of a period's exclusive end. PayCycle builds some ends by adding fixed 24 hour
 * days, which can land an hour either side of midnight, so the nearest midnight is used.
 */
export const endDayNumber = (end) => dayNumber(end + HALF_DAY)

/** Local midnight of the first day with a captured transaction (of any type), or null. */
export const firstCapturedDay = (txs, now = Date.now()) => {
  let first = null
  for (const t of txs) {
    if (t.is_deleted || t.timestamp > now || isPassRow(t)) continue // rows N10 made are not captures
    if (first === null || t.timestamp < first) first = t.timestamp
  }
  return first === null ? null : startOfDay(first)
}

/** True when capture began after the period did, so its totals may be incomplete. */
export const isPartialPeriod = (period, trackingSince) =>
  trackingSince === null || dayNumber(trackingSince) > dayNumber(period.start)

// Drops spaces and ASCII punctuation only, so names in any script stay distinct.
export const normName = (s) => (s || '').toLowerCase().replace(/[\s!-/:-@[-`{-~]/g, '')

export const isKnownMerchant = (name) => !['', 'unknown', 'unknownvendor'].includes(normName(name))
