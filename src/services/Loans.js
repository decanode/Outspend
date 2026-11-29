// The user's own loans (DESIGN.md N19). Pure: no native or DB imports.
// A loan record changes no total. What is still owed comes only from the lender's statement figure
// the user typed, reduced only by principal the user stated. An EMI is never assumed to be principal.
import { KIND, effectiveKind, isPassRow, passedOf, ownAmount, roundMoney as round } from './MoneyKind'
import { isCardPaymentText } from './TransferDetector'
import { matchScore } from './BillMatch'
import { hasEmiWording } from './SubscriptionDetector'
import { isForeignCurrency, formatMoney } from '../regions'
import { dayNumber, startOfDay, normName } from './DayMath'
import { formatDate } from '../utils/format'

const sum = (list) => round(list.reduce((s, n) => s + n, 0))
const known = (n) => n !== null && n !== undefined

/**
 * Why this payment cannot be a loan payment, or null. Only money counted as spending or a loan
 * payment can be one, so linking never changes a total.
 */
export const loanPaymentProblem = (t) => {
  if (!t || isPassRow(t)) return 'missing'
  if (t.is_deleted) return 'deleted'
  if (isForeignCurrency(t)) return 'foreign'
  if (t.type !== 'DEBIT') return 'direction'
  if (passedOf(t)) return 'passing'
  if (isCardPaymentText(t.raw_text)) return 'card_bill' // may already be inside a card's dues
  const kind = effectiveKind(t)
  return kind === KIND.SPEND || kind === KIND.LOAN ? null : 'kind'
}

const PROBLEM = {
  missing: 'The payment can no longer be found.',
  deleted: 'The payment was deleted.',
  foreign: 'The payment is in another currency.',
  direction: 'The payment is now money received.',
  passing: 'The payment is passing through.',
  card_bill: 'This is a card bill payment.',
  kind: 'The payment is no longer counted as spending. Change "What was this?".',
  linked: 'The payment is already linked to a loan.',
  parts: 'Principal, interest and fee cannot be more than the payment.',
  amount: 'Enter 0 or more, or leave it blank.',
}
export const loanProblemText = (reason) => PROBLEM[reason] || 'That could not be saved.'

/** Stated parts of one payment must be 0 or more and fit inside it. */
export const partsProblem = ({ principal = null, interest = null, fee = null }, amount) => {
  const stated = [principal, interest, fee].filter(known)
  if (stated.some(n => !Number.isFinite(n) || n < 0)) return 'amount'
  return sum(stated) > amount + 0.0005 ? 'parts' : null
}

/** A hidden second message stands for the payment that was kept. */
const resolve = (byId, id) => {
  let row = byId.get(id) || null
  const seen = new Set()
  while (row && row.dup_state === 'MERGED' && row.dup_of && byId.has(row.dup_of) && !seen.has(row.id)) {
    seen.add(row.id)
    row = byId.get(row.dup_of)
  }
  return row
}

/**
 * What is still owed.
 * state: 'unknown' (no statement figure) | 'statement' (the figure as typed) | 'reduced' (less known
 * principal paid after it) | 'estimated' (some later payment's principal is not known, or one on the
 * figure's own day may or may not be inside it) | 'closed'.
 */
const owedOf = (loan, payments) => {
  if (loan.closed_at) return { amount: 0, state: 'closed' }
  if (!known(loan.owed_amount) || !loan.owed_at) return { amount: null, state: 'unknown' }
  const day = dayNumber(loan.owed_at)
  const later = payments.filter(p => dayNumber(p.at) > day)
  const paid = sum(later.map(p => p.principal || 0))
  // A payment wholly stated as interest and fee carries no principal, even with that box left blank.
  const unsure = later.some(p => !known(p.principal) && sum([p.interest || 0, p.fee || 0]) < p.amount - 0.0005) ||
    payments.some(p => dayNumber(p.at) === day && p.principal !== 0)
  const amount = Math.max(0, round(loan.owed_amount - paid))
  if (unsure || paid > loan.owed_amount + 0.0005) return { amount, state: 'estimated' }
  return { amount, state: paid > 0 ? 'reduced' : 'statement' }
}

export const owedLabel = (loan, owed) => {
  if (owed.state === 'closed') return `Closed ${formatDate(loan.closed_at)}`
  if (owed.state === 'unknown') return 'Still owed: not known'
  const date = formatDate(loan.owed_at)
  if (owed.state === 'statement') return `Owed ${formatMoney(owed.amount)} on ${date}`
  if (owed.state === 'reduced') return `Owed ${formatMoney(owed.amount)}, from ${date} less principal paid`
  return `Owed about ${formatMoney(owed.amount)} (estimated from ${date})`
}

/** payments: the loan_payments rows; txs: all plain transactions. */
export const loanView = (loan, payments, txs, cards = [], byId = new Map(txs.map(t => [t.id, t]))) => {
  const used = new Set()
  const rows = payments.filter(p => p.loan_id === loan.id).map(p => {
    const t = resolve(byId, p.transaction_id)
    let problem = loanPaymentProblem(t)
    if (!problem && used.has(t.id)) problem = 'linked'
    if (!problem) problem = partsProblem(p, ownAmount(t))
    if (!problem) used.add(t.id)
    return {
      id: p.id, txId: t ? t.id : p.transaction_id, problem,
      at: t ? t.timestamp : p.created_at, amount: t ? ownAmount(t) : 0, merchant: t ? t.merchant : '',
      principal: known(p.principal) ? p.principal : null,
      interest: known(p.interest) ? p.interest : null,
      fee: known(p.fee) ? p.fee : null,
    }
  }).sort((a, b) => b.at - a.at)
  const active = rows.filter(r => !r.problem)
  const owed = owedOf(loan, active)
  const total = (key) => (active.some(r => known(r[key])) ? sum(active.map(r => r[key] || 0)) : null)
  const card = loan.card_id ? cards.find(c => c.id === loan.card_id) || null : null
  return {
    loan, id: loan.id, lender: loan.lender, closed: !!loan.closed_at, payments: rows, owed,
    owedText: owedLabel(loan, owed),
    paid: sum(active.map(r => r.amount)),
    principalPaid: total('principal'), interestPaid: total('interest'), feesPaid: total('fee'),
    // True when some linked payment's interest is not known, so the interest total is only a part.
    interestPartial: active.some(r => r.interest === null),
    cardName: card ? card.name : null,
    inCardDues: !!card && loan.in_card_dues !== false,
  }
}

/**
 * All loans, open first. total: what is still owed on open loans with a known figure, leaving out
 * debts a tracked card's due already holds. It is never taken off the money on hand.
 */
export const loansSummary = ({ loans, payments, txs, cards = [] }) => {
  const byId = new Map(txs.map(t => [t.id, t]))
  const views = loans.map(l => loanView(l, payments, txs, cards, byId))
    .sort((a, b) => a.closed - b.closed || a.lender.localeCompare(b.lender))
  const own = views.filter(v => !v.closed && !v.inCardDues)
  const withFigure = own.filter(v => v.owed.amount !== null)
  return {
    views,
    total: withFigure.length ? sum(withFigure.map(v => v.owed.amount)) : null,
    estimated: withFigure.some(v => v.owed.state === 'estimated'),
    notKnown: own.length - withFigure.length,
    inCard: views.filter(v => !v.closed && v.inCardDues).length,
  }
}

export const totalText = (s) => {
  if (s.total === null) return s.notKnown ? 'Still owed: not known' : null
  const more = s.notKnown ? `, plus ${s.notKnown} not known` : ''
  return `${s.estimated ? 'About ' : ''}${formatMoney(s.total)} owed${more}`
}

const MAX_SUGGESTIONS = 12
const LOOK_BACK_DAYS = 400

/** Payments that may belong to this loan, newest first. Suggestions only: nothing links by itself. */
export const suggestLoanPayments = (loan, { txs, payments, subs = [], now = Date.now() }) => {
  const linked = new Set(payments.map(p => p.transaction_id))
  const sub = subs.find(s => s.id === loan.subscription_id) || null
  const lender = normName(loan.lender)
  const since = now - LOOK_BACK_DAYS * 86400000
  const fits = (t) => {
    if (sub && matchScore(sub, { t, merchant: t.merchant })) return true
    const name = normName(t.merchant)
    if (lender.length >= 4 && name.length >= 4 && (name.includes(lender) || lender.includes(name))) return true
    return loan.emi_amount > 0 && Math.abs(t.amount - loan.emi_amount) <= loan.emi_amount * 0.01 &&
      (effectiveKind(t) === KIND.LOAN || hasEmiWording(t))
  }
  return txs.filter(t => t.timestamp >= since && !linked.has(t.id) && !loanPaymentProblem(t) && fits(t))
    .sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_SUGGESTIONS)
}

/** Every payment that can be linked, newest first, for choosing by hand (an early repayment). */
export const linkablePayments = (txs, payments, max = 30) => {
  const linked = new Set(payments.map(p => p.transaction_id))
  return txs.filter(t => !linked.has(t.id) && !loanPaymentProblem(t))
    .sort((a, b) => b.timestamp - a.timestamp).slice(0, max)
}

/** The next due date (start of day) from the day of month, today included. */
export const nextLoanDue = (dueDay, now = Date.now()) => {
  const today = new Date(startOfDay(now))
  const on = (month) => {
    const last = new Date(today.getFullYear(), month + 1, 0).getDate()
    return new Date(today.getFullYear(), month, Math.min(dueDay, last)).getTime()
  }
  const here = on(today.getMonth())
  return here >= today.getTime() ? here : on(today.getMonth() + 1)
}
