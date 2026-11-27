// Which tracked subscriptions are still to be paid, and which payments already paid them.
// This is what stops a paid bill being subtracted twice (once as spending, once as reserved).

import { spendEntries } from './Analytics'
import { countsAsSpending, isPassRow, withoutPassed, passedOf, countedAmount } from './MoneyKind'
import { isCashMove } from './CashPocket'
import { isForeignCurrency } from '../regions'
import { dayNumber, startOfDay, endDayNumber, normName } from './DayMath'
import { intendedDay, isCardBillName, stripRefs } from './SubscriptionDetector'

// Reference numbers in a payee differ every month and are not part of its name.
const payeeName = (s) => normName(stripRefs(s))

export const OVERDUE_GRACE_DAYS = 3

// How many days before / after its due date a payment can settle an occurrence.
const WINDOWS = { MONTHLY: { early: 10, late: 5 }, YEARLY: { early: 20, late: 15 } }
const EXACT_NAME_RANGE = [0.6, 1.6] // payment / tracked amount: allows price changes and variable bills
const PARTIAL_NAME_TOLERANCE = 0.05

const windowFor = (sub) => WINDOWS[sub.billing_cycle] || WINDOWS.MONTHLY

/** A card bill is never reserved: the card's purchases already count as spending. */
export const isCardBill = (sub) => isCardBillName(`${sub.name || ''} ${sub.merchant || ''}`)

// Month arithmetic from the stored date with the day clamped (31 Jan -> 28 Feb, not 3 Mar).
const shiftMonths = (ts, months) => {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = d.getMonth() + months
  const last = new Date(y, m + 1, 0).getDate()
  return new Date(y, m, Math.min(intendedDay(ts), last)).getTime()
}

/** Due dates of a subscription between two day numbers (inclusive), before and after the stored date. */
export const occurrencesBetween = (sub, fromDay, toDay) => {
  const base = sub.next_billing_date
  if (!Number.isFinite(base)) return []
  const step = sub.billing_cycle === 'YEARLY' ? 12 : 1
  const out = []
  const collect = (first, dir) => {
    for (let k = first, guard = 0; guard < 600; guard++, k += dir) {
      const due = shiftMonths(base, k * step)
      const day = dayNumber(due)
      if (dir > 0 ? day > toDay : day < fromDay) return
      if (day >= fromDay && day <= toDay) out.push({ due, day, stored: k === 0 })
    }
  }
  collect(0, 1)
  collect(-1, -1)
  return out.sort((a, b) => a.day - b.day)
}

/** How well a payment's name and amount fit a subscription; null when they do not. */
export const matchScore = (sub, payment) => {
  if (!(sub.amount > 0)) return null
  const wanted = [payeeName(sub.merchant), payeeName(sub.name)].filter(Boolean)
  const got = [payeeName(payment.t.merchant), payeeName(payment.merchant)].filter(Boolean)
  const ratio = payment.t.amount / sub.amount
  const diff = Math.abs(ratio - 1)
  if (got.some(g => wanted.includes(g))) {
    return ratio >= EXACT_NAME_RANGE[0] && ratio <= EXACT_NAME_RANGE[1] ? { exact: 1, diff } : null
  }
  const partial = got.some(g => wanted.some(w => Math.min(g.length, w.length) >= 4 && (g.includes(w) || w.includes(g))))
  return partial && diff <= PARTIAL_NAME_TOLERANCE ? { exact: 0, diff } : null
}

/** Debits that can settle a bill: spend entries, plus own-account transfers (which are not spending). */
const paymentCandidates = (txs, from, to) => {
  const spends = spendEntries(txs, from, to)
    .filter(e => e.t.type === 'DEBIT' && !isPassRow(e.t))
    // Matching sees only what is not passing through (N10).
    .map(e => ({ t: withoutPassed(e.t), merchant: e.merchant, spent: e.amount, transfer: false }))
  // A bill can also be paid by a transfer or an investment (a monthly SIP): neither is spending.
  const transfers = txs
    .filter(t => !t.is_deleted && t.type === 'DEBIT' && !countsAsSpending(t) && !isCashMove(t) && !isForeignCurrency(t) && t.timestamp >= from && t.timestamp < to &&
      !isPassRow(t) && !(passedOf(t) && !(countedAmount(t) > 0)))
    .map(t => ({ t: withoutPassed(t), merchant: t.merchant, spent: withoutPassed(t).amount, transfer: true }))
  return [...spends, ...transfers].map(p => ({ ...p, day: dayNumber(p.t.timestamp) }))
}

/**
 * Settle every occurrence near the period with at most one payment each (and each payment used
 * once), then say what is still to be paid.
 *
 * Returns {
 *   bills: [{ subscriptionId, name, amount, due, status, paidTxId, paidAt, paidAmount, counted }],
 *     status: 'upcoming' | 'overdue' (both reserved) | 'paid' | 'paid_transfer'
 *     counted: how much of this bill is inside the period's committed money
 *   reserved: unpaid money to keep aside,
 *   paidInSpend: bill payments already inside the period's spending,
 *   paidByTransfer: bill payments in the period that were transfers (not in spending),
 *   ignored: [{ subscriptionId, name, reason: 'card_bill' }]
 * }
 */
export const billsForPeriod = (subs, txs, period, now = Date.now()) => {
  const today = dayNumber(now)
  const startDay = dayNumber(period.start)
  const endDay = endDayNumber(period.end)
  const ignored = []
  const occurrences = []
  for (const sub of subs) {
    if (!sub.is_active || !(sub.amount > 0)) continue
    if (isCardBill(sub)) { ignored.push({ subscriptionId: sub.id, name: sub.name, reason: 'card_bill' }); continue }
    const w = windowFor(sub)
    const from = Math.min(startDay - w.late, today - OVERDUE_GRACE_DAYS)
    for (const o of occurrencesBetween(sub, from, endDay + w.early - 1)) occurrences.push({ ...o, sub, payment: null })
  }
  occurrences.sort((a, b) => a.day - b.day)

  // Older payments are only used as proof that a bill is really captured.
  const payments = paymentCandidates(txs, 0, Math.max(period.end, startOfDay(now) + 2 * 86400000))
  const pairs = []
  for (const o of occurrences) {
    const w = windowFor(o.sub)
    for (const p of payments) {
      const gap = p.day - o.day
      if (gap < -w.early || gap > w.late) continue
      const score = matchScore(o.sub, p)
      if (score) pairs.push({ o, p, ...score, gap: Math.abs(gap) })
    }
  }
  // Best fits first: exact name, then closest amount, then closest date.
  pairs.sort((a, b) => b.exact - a.exact || a.diff - b.diff || a.gap - b.gap || a.o.day - b.o.day)
  const used = new Set()
  for (const { o, p } of pairs) {
    if (o.payment || used.has(p.t.id)) continue
    o.payment = p
    used.add(p.t.id)
  }

  const hasHistory = (sub, beforeDay) => payments.some(p => p.day < beforeDay && matchScore(sub, p))

  const bills = []
  let reserved = 0
  let paidInSpend = 0
  let paidByTransfer = 0
  for (const o of occurrences) {
    const inPeriod = o.day >= startDay && o.day < endDay
    const row = { subscriptionId: o.sub.id, name: o.sub.name, amount: o.sub.amount, due: o.due, status: null, paidTxId: null, paidAt: null, paidAmount: null, counted: 0 }
    if (o.payment) {
      const { t, spent, transfer } = o.payment
      const paidInPeriod = t.timestamp >= period.start && t.timestamp < period.end
      if (!paidInPeriod && !inPeriod) continue
      row.status = transfer ? 'paid_transfer' : 'paid'
      row.paidTxId = t.id
      row.paidAt = t.timestamp
      row.paidAmount = spent
      if (paidInPeriod) {
        row.counted = spent
        if (transfer) paidByTransfer += spent
        else paidInSpend += spent
      }
    } else {
      if (o.day >= today && o.day < endDay) {
        row.status = 'upcoming'
      } else if (
        // Recently due and not seen yet. A date worked out backwards is only trusted when an
        // earlier payment shows this bill really gets captured.
        o.day < today && o.day >= today - OVERDUE_GRACE_DAYS &&
        (o.stored || hasHistory(o.sub, o.day - windowFor(o.sub).early))
      ) {
        row.status = 'overdue'
      } else {
        continue
      }
      row.counted = o.sub.amount
      reserved += o.sub.amount
    }
    bills.push(row)
  }
  return { bills, reserved, paidInSpend, paidByTransfer, ignored }
}
