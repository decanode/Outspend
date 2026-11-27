import { isForeignCurrency, getRegion } from '../regions'
import { parseDateInput, toDateInput } from '../utils/format'
import { isOrdinaryPayment, effectiveKind, KIND } from './MoneyKind'
import { isCardPaymentText } from './TransferDetector'
import { matchMerchant, emiWording } from './MerchantMatcher'
import { normName, isKnownMerchant } from './DayMath'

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

const CARD_BILL = /credit\s*card|\bcard\s*(?:bill|payment|dues?)\b|\bcc\s*(?:bill|payment|dues?)\b/i

/** A card bill is never recurring spending: the card's purchases already count. */
export const isCardBillName = (name) => CARD_BILL.test(name || '')

// Investment payees the merchant list may not know. A bare "sip" can be a name, so it is not here.
const INVEST_TEXT = /mutual\s*fund|\bsip\s+(?:instal|debit|payment|mandate)|\brecurring deposit\b|\bppf\b/i
const MAY_BE_EMI = /emi|loan/i

/** A payee without long reference numbers, so "ABC FIN-0012345" and "ABC FIN-0098765" are one payee. */
export const stripRefs = (name) => {
  const text = String(name || '')
  if (text.includes('@')) return text // a UPI id: its digits say who it is
  const out = text.replace(/[\s\-/#:*_.]*\d{6,}/g, '').trim()
  return /[a-z]{3}/i.test(out) ? out : text
}

const payeeKey = (name) => norm(stripRefs(name))

/**
 * Whether this payment may be an EMI or subscription at all: an outgoing spending or loan payment.
 * Investments, transfers, card bills, cash and passing-through money never are.
 */
export const canRecur = (t) => {
  if (!isOrdinaryPayment(t) || t.is_deleted || t.type !== 'DEBIT' || isForeignCurrency(t) || t.to_account_id) return false
  const kind = effectiveKind(t)
  if (kind !== KIND.SPEND && kind !== KIND.LOAN) return false
  return !isCardPaymentText(t.raw_text) && !isCardBillName(t.merchant)
}

/** Wording that marks an investment or similar, unless the user or a payee rule already said what it was. */
export const looksLikeNotABill = (t) => {
  if (t.kind) return false
  if (INVEST_TEXT.test(t.merchant || '')) return true
  const match = matchMerchant({ payee: t.merchant, text: t.raw_text, region: getRegion().id, type: t.type })
  return !!match && [KIND.INVEST, KIND.TRANSFER, KIND.CASH].includes(match.kind)
}

export const hasEmiWording = (t) =>
  MAY_BE_EMI.test(`${t.merchant || ''} ${t.raw_text || ''}`) && emiWording(t.merchant, t.raw_text)

const within = (a, b, share) => Math.abs(a - b) <= b * share

const gapsOf = (charges) => charges.slice(1).map((t, i) => (t.timestamp - charges[i].timestamp) / DAY)

const oneMonth = (g) => g >= 26 && g <= 35
const twoMonths = (g) => g >= 56 && g <= 66

/** Monthly even with a month or so not captured: each gap is one or two months, at least one of them one. */
const monthlyWithMisses = (gaps) => gaps.some(oneMonth) && gaps.every(g => oneMonth(g) || twoMonths(g))

const cycleOf = (charges) => {
  const gaps = gapsOf(charges)
  const gap = median(gaps)
  if (oneMonth(gap)) return 'MONTHLY'
  if (gap >= 350 && gap <= 380) return 'YEARLY'
  return monthlyWithMisses(gaps) ? 'MONTHLY' : null
}

/** The repeating series among one payee's payments, oldest first. */
const findSeries = (sorted) => {
  const out = []
  let rest = sorted
  if (sorted.length >= 2) {
    const amt = median(sorted.map(t => t.amount))
    const similar = sorted.filter(t => within(t.amount, amt, 0.05))
    const cycle = similar.length >= 2 ? cycleOf(similar) : null
    if (cycle) {
      out.push({ charges: similar, amount: amt, cycle })
      rest = sorted.filter(t => !similar.includes(t))
    }
  }
  // Other payments to the same payee can hide a bill (two loans from one lender, or one-off buys).
  // To avoid chance matches this needs three charges of exactly one amount, every gap monthly.
  const byAmount = new Map()
  for (const t of rest) byAmount.set(t.amount, [...(byAmount.get(t.amount) || []), t])
  for (const [amount, charges] of byAmount) {
    if (charges.length >= 3 && monthlyWithMisses(gapsOf(charges))) out.push({ charges, amount, cycle: 'MONTHLY' })
  }
  return out
}

/** Clear EMI wording is enough after one payment. One item per distinct amount, outside the series. */
const firstEmis = (sorted, series) => {
  const out = []
  for (let i = sorted.length - 1; i >= 0; i--) {
    const t = sorted[i]
    if ([...series, ...out].some(s => s.charges.includes(t) || within(t.amount, s.amount, 0.05))) continue
    if (hasEmiWording(t)) out.push({ charges: [t], amount: t.amount, cycle: 'MONTHLY' })
  }
  return out
}

/**
 * Whether a series is already tracked. `others` are the payee's payments outside the series: a
 * second item from one payee is offered only when they show the tracked one is a different bill.
 */
const isTracked = (series, key, others, existing) => {
  const ids = new Set(series.charges.map(t => t.id))
  return existing.some(s => {
    if (s.detected_from_tx_id && ids.has(s.detected_from_tx_id)) return true
    const names = [s.merchant, s.name].map(payeeKey).filter(Boolean)
    const fits = s.amount > 0 && within(series.amount, s.amount, 0.05)
    if (names.includes(key)) {
      if (!(s.amount > 0) || fits) return true
      return !others.some(t => within(t.amount, s.amount, 0.05))
    }
    // A hand-typed name such as "Netflix family" for the payee "Netflix".
    return fits && names.some(n => {
      const a = normName(n)
      const b = normName(key)
      return Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))
    })
  })
}

/** Dismissed under the payee's plain key (also all older dismissals) or under this amount. */
export const dismissKeys = (s) => [s.baseKey, `${s.baseKey}:${Math.round(s.amount)}`, ...(s.writtenKeys || [])]
export const isDismissed = (s, dismissed) => dismissKeys(s).some(k => dismissed.includes(k))

/**
 * Find EMIs, subscriptions and regular bills that are not tracked yet.
 *   Repeats: same payee, amounts within +/-5% of the median, gaps of roughly a month or a year.
 *   EMIs: also offered after one payment when the wording is clear (firstPayment: true).
 * group is 'EMI' or 'SUB'.
 */
export const detectSubscriptions = (txs, { existing = [], dismissed = [], now = Date.now() } = {}) => {
  const groups = new Map()
  for (const t of txs) {
    if (!canRecur(t) || !isKnownMerchant(t.merchant)) continue
    const k = payeeKey(t.merchant)
    if (!k) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }

  const out = []
  for (const [k, list] of groups) {
    if (list.length < 2 && !hasEmiWording(list[0])) continue
    const sorted = [...list].sort((a, b) => a.timestamp - b.timestamp)
    const repeats = findSeries(sorted)
    // A subscription that has not charged for two cycles is probably cancelled.
    const live = [...repeats, ...firstEmis(sorted, repeats)].filter(s =>
      (now - s.charges[s.charges.length - 1].timestamp) / DAY <= (s.cycle === 'MONTHLY' ? 70 : 400))

    for (const series of live) {
      const { charges, cycle } = series
      const last = charges[charges.length - 1]
      if (looksLikeNotABill(last)) continue
      if (isTracked(series, k, sorted.filter(t => !charges.includes(t)), existing)) continue

      const merchant = stripRefs(last.merchant)
      const baseKey = subscriptionKey(merchant, cycle)
      const amount = Math.round(series.amount * 100) / 100
      const item = {
        baseKey,
        key: live.filter(o => o.cycle === cycle).length > 1 ? `${baseKey}:${Math.round(amount)}` : baseKey,
        merchant,
        amount,
        cycle,
        group: charges.some(t => t.kind === KIND.LOAN || hasEmiWording(t)) ? 'EMI' : 'SUB',
        firstPayment: charges.length === 1,
        lastDate: last.timestamp,
        nextDate: rollForward(addCycle(last.timestamp, cycle, chargeDay(charges)), cycle, now),
        txId: last.id,
        // An older dismissal may carry the payee as one charge wrote it, reference number included.
        writtenKeys: charges.map(t => subscriptionKey(t.merchant, cycle)),
      }
      if (isDismissed(item, dismissed)) continue
      out.push(item)
    }
  }
  return out.sort((a, b) => b.amount - a.amount)
}
