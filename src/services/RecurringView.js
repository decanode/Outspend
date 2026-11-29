// The two groups of recurring payments (DESIGN.md N16) and what Money and Today say about them.
// Pure: no native or DB imports.
import { stripRefs, canRecur, looksLikeNotABill, hasEmiWording, isCardBillName, rollForward, addCycle, subscriptionKey } from './SubscriptionDetector'
import { billsForPeriod } from './BillMatch'
import { KIND } from './MoneyKind'
import { startOfDay, addDays, dayNumber, normName, isKnownMerchant } from './DayMath'
import { formatMoney } from '../regions'
import { formatDate } from '../utils/format'

export const GROUP = Object.freeze({ EMI: 'EMI', SUB: 'SUB' })
export const GROUP_IDS = [GROUP.EMI, GROUP.SUB]
export const GROUP_TITLES = { EMI: 'EMIs and loan payments', SUB: 'Subscriptions and regular bills' }
export const GROUP_CHOICES = { EMI: 'EMI or loan', SUB: 'Subscription or bill' }
export const DUE_SOON_DAYS = 3

const NAMED_EMI = /\bemi\b|\bloan\b/i
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const chosen = (planGroups, key) => (planGroups && GROUP_IDS.includes(planGroups[key]) ? planGroups[key] : null)

/** A tracked item's group: the user's choice, else what its name or first payment says. */
export const groupOf = (sub, planGroups = {}, source = null) => {
  const own = chosen(planGroups, sub.id)
  if (own) return own
  if (NAMED_EMI.test(`${sub.name || ''} ${sub.merchant || ''}`)) return GROUP.EMI
  return source && (source.kind === KIND.LOAN || hasEmiWording(source)) ? GROUP.EMI : GROUP.SUB
}

export const trackedGroups = (subs, planGroups, txs) => {
  const byId = new Map(txs.map(t => [t.id, t]))
  return Object.fromEntries(subs.map(s => [s.id, groupOf(s, planGroups, byId.get(s.detected_from_tx_id) || null)]))
}

/** Suggestions with the user's group choice applied. */
export const withGroups = (items, planGroups = {}) => items.map(s => ({ ...s, group: chosen(planGroups, s.key) || s.group }))

/** The tracked item that already stands for this payment or suggestion, or null. */
export const trackedMatch = (item, subs) => {
  const name = normName(stripRefs(item.merchant))
  return subs.find(s => (item.txId && s.detected_from_tx_id === item.txId) ||
    (s.billing_cycle === item.cycle && Math.abs(item.amount - s.amount) <= s.amount * 0.05 &&
      [s.merchant, s.name].some(n => normName(stripRefs(n)) === name))) || null
}

/**
 * What marking this payment would track. null when it can never be an EMI or subscription;
 * { problem: 'unnamed' } when it needs a name first, since later payments are matched by name.
 */
export const candidateFromPayment = (t, cycle = 'MONTHLY', now = Date.now()) => {
  if (!canRecur(t) || !(t.amount > 0) || looksLikeNotABill(t)) return null
  if (!isKnownMerchant(t.merchant)) return { problem: 'unnamed' }
  const merchant = stripRefs(t.merchant)
  return {
    key: subscriptionKey(merchant, cycle),
    merchant,
    amount: t.amount,
    cycle,
    group: t.kind === KIND.LOAN || hasEmiWording(t) ? GROUP.EMI : GROUP.SUB,
    nextDate: rollForward(addCycle(t.timestamp, cycle), cycle, now),
    txId: t.id,
  }
}

/**
 * What the payment screen shows. null: no row (it can never be an EMI or subscription).
 * Otherwise { tracked: { sub, group } | null, others: same-payee items at other amounts }.
 */
export const paymentPlan = (t, subs, planGroups = {}) => {
  const candidate = candidateFromPayment(t)
  if (!candidate) return null
  if (candidate.problem) return { tracked: null, others: [] }
  const sub = trackedMatch(candidate, subs) || trackedMatch({ ...candidate, cycle: 'YEARLY' }, subs)
  if (sub) return { tracked: { sub, group: groupOf(sub, planGroups, t) }, others: [] }
  const name = normName(candidate.merchant)
  return { tracked: null, others: subs.filter(s => [s.merchant, s.name].some(n => normName(stripRefs(n)) === name)) }
}

export const monthlyAmount =(s) => (s.billing_cycle === 'YEARLY' ? s.amount / 12 : s.amount)

const nextDue = (sub, now) => {
  const today = startOfDay(now)
  return sub.next_billing_date >= today ? sub.next_billing_date : rollForward(sub.next_billing_date, sub.billing_cycle, today - 1)
}

const rowOf = (sub, now) => {
  const yearly = sub.billing_cycle === 'YEARLY'
  const due = sub.is_active ? nextDue(sub, now) : null
  const cardBill = isCardBillName(`${sub.name} ${sub.merchant || ''}`)
  const state = !sub.is_active ? 'Paused, no reminder'
    : `Next ${formatDate(due)}, ${yearly ? 'yearly' : 'monthly'}. Reminder 3 days before`
  const notes = [
    sub.is_active && sub.trial_end >= startOfDay(now) ? `Free trial ends ${formatDate(sub.trial_end)}` : null,
    yearly ? `${formatMoney(Math.round(monthlyAmount(sub)))} a month` : null,
    cardBill ? 'Card bill: not added to the monthly cost' : null,
  ].filter(Boolean)
  return { id: sub.id, name: sub.name, due, cardBill, active: !!sub.is_active, amountText: formatMoney(sub.amount), subtitle: [state, ...notes].join('. ') }
}

/**
 * The "Every month" section. suggestions: found, not tracked, not dismissed (with groups applied).
 * groups: tracked item id -> group, for items whose group comes from their first payment.
 */
export const everyMonthView = ({ subs: all, suggestions = [], planGroups = {}, groups = {}, charged = {}, now = Date.now() }) => {
  // Cancelled items (N20) are history: outside the lists and costs. One that charged again comes first.
  const subs = all.filter(s => !s.cancelled_at)
  const cancelled = all.filter(s => s.cancelled_at).map(s => {
    const again = charged[s.id]
    return {
      id: s.id, name: s.name, amountText: formatMoney(s.amount), chargedAgain: !!again,
      subtitle: again ? `Charged again: ${formatMoney(again.amount)} on ${formatDate(again.at)}` : `Cancelled ${formatDate(s.cancelled_at)}`,
    }
  }).sort((a, b) => b.chargedAgain - a.chargedAgain || a.name.localeCompare(b.name))
  const sections = GROUP_IDS.map(id => {
    const mine = subs.filter(s => (chosen(planGroups, s.id) || groups[s.id] || groupOf(s, planGroups)) === id)
    const rows = mine.map(s => rowOf(s, now))
      .sort((a, b) => (a.due === null) - (b.due === null) || a.due - b.due || a.name.localeCompare(b.name))
    const counted = mine.filter(s => s.is_active && !isCardBillName(`${s.name} ${s.merchant || ''}`))
    const monthly = counted.reduce((sum, s) => sum + monthlyAmount(s), 0)
    return {
      id,
      title: GROUP_TITLES[id],
      monthly,
      monthlyText: `${formatMoney(Math.round(monthly))} a month`,
      yearlyText: `${formatMoney(Math.round(monthly * 12))} a year`,
      yearlyNote: counted.some(s => s.billing_cycle === 'YEARLY') ? 'Includes yearly ones, shown per month.' : null,
      rows,
      found: suggestions.filter(s => s.group === id),
    }
  })
  const upcoming = sections.flatMap(s => s.rows).filter(r => r.due !== null && !r.cardBill).sort((a, b) => a.due - b.due)[0]
  return {
    sections,
    total: sections.reduce((sum, s) => sum + s.monthly, 0),
    next: upcoming ? `Next: ${upcoming.name}, ${upcoming.amountText} on ${formatDate(upcoming.due)}` : null,
    newCount: suggestions.length,
    newText: suggestions.length ? `${plural(suggestions.length, 'new item')} found` : null,
    yearlyTotal: sections.reduce((sum, s) => sum + s.monthly, 0) * 12,
    cancelled,
    empty: !all.length && !suggestions.length,
  }
}

export const foundText = (s) => {
  const every = s.cycle === 'YEARLY' ? 'yearly' : 'monthly'
  return s.firstPayment
    ? 'Looks like an EMI from the wording of one payment. Track it and get a reminder?'
    : `Seen repeating ${every}. Track it and get a reminder?`
}

/**
 * Today's compact card: only when something new was found, or a tracked bill not yet paid is due
 * within 3 days. null otherwise.
 */
export const recurringCard = ({ subs, txs, newCount = 0, now = Date.now() }) => {
  const period = { start: startOfDay(now), end: addDays(now, DUE_SOON_DAYS + 1) }
  const due = billsForPeriod(subs, txs, period, now).bills
    .filter(b => b.status === 'upcoming' && dayNumber(b.due) >= dayNumber(now))
    .sort((a, b) => a.due - b.due)
  if (!due.length && !newCount) return null
  const found = newCount ? `${newCount === 1 ? '1 new EMI or subscription' : `${newCount} new EMIs or subscriptions`} found` : null
  let dueTitle = null
  if (due.length) {
    const days = dayNumber(due[0].due) - dayNumber(now)
    const when = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
    dueTitle = `${due[0].name}, ${formatMoney(due[0].amount)} due ${when}`
  }
  const more = due.length > 1 ? `And ${due.length - 1} more due soon. ` : ''
  return {
    title: dueTitle || found,
    detail: `${more}${dueTitle && found ? `${found}. ` : ''}See Every month in Money.`,
  }
}
