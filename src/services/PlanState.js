// N20 subscription states (cancelled, charged again, "Still using it?") and the free-trial and loan
// reminders. Pure: no native or DB imports.
import { matchScore, isCardBill } from './BillMatch'
import { canRecur } from './SubscriptionDetector'
import { nextLoanDue } from './Loans'
import { dayNumber, addDays } from './DayMath'
import { formatMoney } from '../regions'
import { formatDate } from '../utils/format'

const DAY = 86400000

export const isCancelled = (sub) => !!sub.cancelled_at

const fitFor = (sub, t) => matchScore(sub, { t, merchant: t.merchant })
const better = (a, b) => a.exact > b.exact || (a.exact === b.exact && a.diff <= b.diff)

/**
 * Cancelled items that charged again after the day they were marked: { id -> { at, amount, count } },
 * the newest charge. A payment that fits an active item at least as well belongs to that one.
 */
export const chargedAgain = (subs, txs) => {
  const out = {}
  const cancelled = subs.filter(isCancelled)
  if (!cancelled.length) return out
  const active = subs.filter(s => s.is_active)
  for (const t of txs) {
    if (!canRecur(t)) continue
    for (const sub of cancelled) {
      if (dayNumber(t.timestamp) <= dayNumber(sub.cancelled_at)) continue
      const score = fitFor(sub, t)
      if (!score || active.some(a => { const s = fitFor(a, t); return s && better(s, score) })) continue
      const seen = out[sub.id]
      out[sub.id] = {
        at: seen ? Math.max(seen.at, t.timestamp) : t.timestamp,
        amount: !seen || t.timestamp > seen.at ? t.amount : seen.amount,
        count: (seen ? seen.count : 0) + 1,
      }
    }
  }
  return out
}

export const USING_AFTER_DAYS = 180
export const USING_EVERY_DAYS = 180

/**
 * The one item to ask "Still using it?" about, or null: an active subscription (not an EMI or card
 * bill) paid for at least six months, not asked in the last six. At most one question in six months
 * per item, and one item at a time. groups: id -> 'EMI' | 'SUB'.
 */
export const stillUsing = (subs, txs, groups, now = Date.now()) => {
  // After any answer, nothing else is asked for a month.
  if (subs.some(s => s.checked_at && now - s.checked_at < 30 * DAY)) return null
  const found = []
  for (const sub of subs) {
    if (!sub.is_active || isCancelled(sub) || groups[sub.id] !== 'SUB' || isCardBill(sub)) continue
    if (sub.checked_at && now - sub.checked_at < USING_EVERY_DAYS * DAY) continue
    const dates = txs.filter(t => canRecur(t) && fitFor(sub, t)).map(t => t.timestamp)
    if (!dates.length) continue
    const first = Math.min(...dates)
    // It must still be charging, or the question is about something already gone.
    const quiet = (sub.billing_cycle === 'YEARLY' ? 400 : 70) * DAY
    if (now - first >= USING_AFTER_DAYS * DAY && now - Math.max(...dates) <= quiet) found.push({ sub, first })
  }
  found.sort((a, b) => a.first - b.first)
  return found.length ? found[0].sub : null
}

export const PLAN_REMINDER_PREFIXES = ['trial-', 'loan-']
const LEAD_DAYS = 3
const HOUR = 9

const at9 = (ts, daysBefore) => {
  const d = new Date(addDays(ts, -daysBefore))
  d.setHours(HOUR, 0, 0, 0)
  return d.getTime()
}

/**
 * Free-trial and loan due reminders still ahead: [{ id, at, title, body }]. A loan whose tracked EMI
 * is active gets none: that item already reminds, so one bill never reminds twice.
 */
export const planReminders = (subs, loans, now = Date.now()) => {
  const out = []
  for (const s of subs) {
    if (!s.is_active || isCancelled(s) || !s.trial_end) continue
    const at = at9(s.trial_end, LEAD_DAYS)
    if (at <= now) continue
    out.push({
      id: `trial-${s.id}`, at, title: 'Free trial ending',
      body: `The ${s.name} free trial ends on ${formatDate(s.trial_end)}. It may then charge ${formatMoney(s.amount)}.`,
    })
  }
  for (const l of loans) {
    if (!l.remind || l.closed_at || !(l.due_day >= 1)) continue
    if (l.subscription_id && subs.some(s => s.id === l.subscription_id && s.is_active)) continue
    let due = nextLoanDue(l.due_day, now)
    if (at9(due, LEAD_DAYS) <= now) due = nextLoanDue(l.due_day, addDays(due, 1))
    if (l.end_date && dayNumber(due) > dayNumber(l.end_date)) continue
    const amount = l.emi_amount > 0 ? `, ${formatMoney(l.emi_amount)},` : ''
    out.push({ id: `loan-${l.id}`, at: at9(due, LEAD_DAYS), title: 'Loan payment due', body: `${l.lender} payment${amount} is due on ${formatDate(due)}.` })
  }
  return out
}
