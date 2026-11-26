// N3: days with no spending, and the streak. Only counted from the first captured day.

import { spendEntries } from './Analytics'
import { dayNumber, startOfDay, addDays, endDayNumber, firstCapturedDay } from './DayMath'

/**
 * A day is a no-spend day when spendEntries has nothing above zero on it (transfers, income,
 * foreign currency and shares of 0 are not spending; a refund never cancels the day's spending).
 * Today is unfinished, so it is never counted; `todayClear` reports it.
 *
 * start / end (exclusive) optionally limit days, countedDays, noSpendDays and bestStreak.
 * currentStreak (finished days in a row up to yesterday, 0 once you have spent today) always
 * looks at all tracked days.
 */
export const noSpendStats = (txs, { start = null, end = null, now = Date.now() } = {}) => {
  const trackingSince = firstCapturedDay(txs, now)
  if (trackingSince === null) {
    return { trackingSince: null, from: null, countedDays: 0, noSpendDays: 0, days: [], bestStreak: 0, currentStreak: 0, todayClear: null }
  }
  const spendDays = new Set(
    spendEntries(txs, trackingSince, addDays(now, 1)).filter(e => e.amount > 0).map(e => dayNumber(e.t.timestamp))
  )
  const today = dayNumber(now)
  const todayClear = !spendDays.has(today)

  const from = start === null ? trackingSince : Math.max(startOfDay(start), trackingSince)
  const toDay = end === null ? today : Math.min(endDayNumber(end), today)
  const days = []
  let countedDays = 0
  let run = 0
  let bestStreak = 0
  for (let d = from, n = dayNumber(from); n < toDay; d = addDays(d, 1), n++) {
    countedDays++
    if (spendDays.has(n)) { run = 0; continue }
    days.push(d)
    bestStreak = Math.max(bestStreak, ++run)
  }

  let currentStreak = 0
  if (todayClear) {
    const firstDay = dayNumber(trackingSince)
    for (let n = today - 1; n >= firstDay && !spendDays.has(n); n--) currentStreak++
  }

  return { trackingSince, from, countedDays, noSpendDays: days.length, days, bestStreak, currentStreak, todayClear }
}
