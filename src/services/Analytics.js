import { UNCATEGORIZED, PROFIT_CATEGORY, isIncomeValue } from '../constants/categories'
import { isForeignCurrency, dateLocale } from '../regions'
import { isCardPaymentText, isCardReceiptNotice } from './TransferDetector'
import { KIND, effectiveKind, isTransfer, isSpendingKind, ownAmount, passedOf, countedAmount, gainOf, roundMoney } from './MoneyKind'

/** A stored category that spending views may use: never an income one. */
const spendingValue = (value) => (value && !isIncomeValue(value) ? value : null)

export const monthBounds = (year, month) => ({
  start: new Date(year, month, 1).getTime(),
  end: new Date(year, month + 1, 1).getTime(), // exclusive
})

export const shiftMonth = ({ year, month }, delta) => {
  const d = new Date(year, month + delta, 1)
  return { year: d.getFullYear(), month: d.getMonth() }
}

export const monthLabel = ({ year, month }) =>
  new Date(year, month, 1).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })

const live = (txs) => txs.filter(t => !t.is_deleted)

/** A transfer between your own accounts/cards (or a card bill payment) is not spending or income. */
export { isTransfer }

const hasShare = (t) => t.my_share !== null && t.my_share !== undefined && t.my_share >= 0

/**
 * What a payment counts as for you: your share of a split payment, else the full amount, minus any
 * part that is passing through (N10).
 */
export const shareOf = (t) => countedAmount(t)

/** The part of an original payment that counted, as a fraction: money back reduces totals by this much of itself. */
const countedFraction = (original) => (original && original.amount > 0 && (hasShare(original) || passedOf(original))
  ? countedAmount(original) / original.amount
  : 1)

/** A row's own amount minus what is passing through (for money in and refunds). */
const unpassed = (t) => (passedOf(t) ? roundMoney(t.amount - passedOf(t)) : t.amount)

/** Nothing of this row is left to count because all of it is passing through. */
const fullyPassed = (t) => passedOf(t) > 0 && !(passedOf(t) < ownAmount(t))

/** Live home-currency rows in [start, end), each with its effective kind and the payment it reverses. */
const kindRows = (txs, start, end) => {
  const all = live(txs)
  const byId = new Map(all.map(t => [t.id, t]))
  const out = []
  for (const t of all) {
    if (t.timestamp < start || t.timestamp >= end || isForeignCurrency(t)) continue
    const linked = t.linked_transaction_id ? byId.get(t.linked_transaction_id) || null : null
    out.push({ t, linked, kind: effectiveKind(t, linked) })
  }
  return out
}

/**
 * Signed spend entries for [start, end): spending and loan payments add your share, money back
 * (kind REFUND) subtracts (scaled to your share when the original was split). Income, transfers,
 * cash moves and investments are ignored. `loan` marks entries that belong to the loan subtotal:
 * it is part of spending, never added on top of it.
 */
export const spendEntries = (txs, start, end) => {
  const out = []
  for (const { t, linked, kind } of kindRows(txs, start, end)) {
    if (!isSpendingKind(kind) || fullyPassed(t)) continue
    let amount
    if (kind === KIND.REFUND) {
      amount = -unpassed(t) * countedFraction(linked)
    } else {
      amount = shareOf(t)
    }
    out.push({
      t,
      amount,
      category: spendingValue(t.category) || spendingValue(linked && linked.category) || UNCATEGORIZED,
      merchant: (linked && linked.merchant) || t.merchant,
      kind,
      loan: kind === KIND.LOAN || (kind === KIND.REFUND && !!linked && effectiveKind(linked) === KIND.LOAN),
    })
  }
  return out
}

export const aggregateSpend = (txs, start, end) => {
  const byCategory = new Map()
  const byMerchant = new Map()
  let total = 0
  const add = (map, key, value) => map.set(key, (map.get(key) || 0) + value)

  for (const e of spendEntries(txs, start, end)) {
    add(byCategory, e.category, e.amount)
    add(byMerchant, e.merchant, e.amount)
    total += e.amount
  }

  const toList = (map) =>
    [...map.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .filter(x => x.amount > 0)
      .sort((a, b) => b.amount - a.amount)

  return {
    total: Math.max(total, 0),
    categories: toList(byCategory),
    merchants: toList(byMerchant),
  }
}

/**
 * Income in [start, end): [{ t, amount, category }]. Money that counts as income, plus the gain part
 * of investment money coming back (category Profit). A row with no income category (every row stored
 * before N15) is UNCATEGORIZED; the amount counts all the same.
 */
export const incomeEntries = (txs, start, end) => {
  const out = []
  for (const { t, kind } of kindRows(txs, start, end)) {
    // A credit posted to a card (refund, adjustment, bill payment) is never personal income.
    if (t.card_id) continue
    if (kind === KIND.INCOME) {
      out.push({ t, amount: unpassed(t), category: isIncomeValue(t.category) ? t.category : UNCATEGORIZED })
    } else if (kind === KIND.INVEST && gainOf(t) > 0) {
      out.push({ t, amount: gainOf(t), category: PROFIT_CATEGORY })
    }
  }
  return out
}

/** Money received in [start, end): salary, gifts, interest. Refunds and transfers are not income. */
export const incomeTotal = (txs, start, end) => incomeEntries(txs, start, end).reduce((sum, e) => sum + e.amount, 0)

/** Income by category, largest first: [{ name, amount }]. The amounts add up to incomeTotal. */
export const incomeByCategory = (txs, start, end) => {
  const map = new Map()
  for (const e of incomeEntries(txs, start, end)) map.set(e.category, roundMoney((map.get(e.category) || 0) + e.amount))
  return [...map.entries()].map(([name, amount]) => ({ name, amount })).filter(x => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
}

/**
 * Money put into investments in [start, end): [{ t, amount }]. Only payments count; one that was
 * reversed (a refund linked to it) is taken off. Other money coming back is neither taken off nor
 * income. This is money put in, not what it is worth now.
 */
export const investedEntries = (txs, start, end) => {
  const out = []
  for (const { t, linked, kind } of kindRows(txs, start, end)) {
    if (kind !== KIND.INVEST || fullyPassed(t)) continue
    if (t.type === 'DEBIT') out.push({ t, amount: shareOf(t) })
    else if (t.type === 'REFUND' && linked && linked.type === 'DEBIT') {
      // A split original keeps the old rule (the whole refund comes off).
      // Any gain part counts as income, so only the original money comes off.
      const original = roundMoney(unpassed(t) - gainOf(t))
      out.push({ t, amount: -original * (passedOf(linked) ? countedAmount(linked) / ownAmount(linked) : 1) })
    }
  }
  return out
}

const netSum = (entries) => Math.max(entries.reduce((sum, e) => sum + e.amount, 0), 0)

export const investedTotal = (txs, start, end) => netSum(investedEntries(txs, start, end))

/** Loan payments in [start, end). Already inside the spending total. */
export const loanTotal = (txs, start, end) => netSum(spendEntries(txs, start, end).filter(e => e.loan))

const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }

/** Spend per day for the last `days` days ending today (oldest first). */
export const dailySpend = (txs, now = Date.now(), days = 7) => {
  const today = startOfDay(now)
  const out = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const start = d.getTime()
    const next = new Date(d)
    next.setDate(next.getDate() + 1)
    out.push({ start, label: d.toLocaleDateString(dateLocale(), { weekday: 'short' }).slice(0, 2), amount: aggregateSpend(txs, start, next.getTime()).total })
  }
  return out
}

/**
 * Current balance = balance at last reconciliation + money movements since.
 * A cash withdrawal is one row: it leaves `account_id` and arrives in `to_account_id`. The arrival
 * counts only while the row is a transfer, so a row turned back into spending is not also cash.
 */
export const accountBalance = (account, txs) => {
  let bal = account.balance || 0
  for (const t of live(txs)) {
    if (t.timestamp <= account.last_reconciled_at || isForeignCurrency(t)) continue
    if (t.account_id === account.id) bal += t.type === 'DEBIT' ? -t.amount : t.amount
    if (t.to_account_id === account.id && effectiveKind(t) === KIND.CASH) bal += t.type === 'DEBIT' ? t.amount : -t.amount
  }
  return bal
}

/** Start of the credit-card billing cycle that contains `now`. */
export const cycleStart = (billingDay, now = Date.now()) => {
  const day = Math.min(Math.max(billingDay || 1, 1), 28)
  const d = new Date(now)
  const start = new Date(d.getFullYear(), d.getMonth(), day)
  if (start.getTime() > now) start.setMonth(start.getMonth() - 1)
  return start.getTime()
}

export const cardSpend = (card, txs, now = Date.now()) => {
  const from = cycleStart(card.billing_day, now)
  let spend = 0
  for (const t of live(txs)) {
    if (t.card_id !== card.id || t.timestamp < from || isForeignCurrency(t)) continue
    if (t.type === 'DEBIT') spend += isCardPaymentText(t.raw_text) || isCardReceiptNotice(t.raw_text) ? 0 : t.amount
    else if (t.type === 'REFUND') spend -= t.amount
  }
  return Math.max(spend, 0)
}

export const utilisation = (spend, limit) => (limit > 0 ? Math.min(spend / limit, 1) : 0)
export const utilisationLevel = (ratio) => (ratio >= 0.95 ? 'critical' : ratio >= 0.8 ? 'warning' : 'ok')

// Money formatting is region-aware and lives in src/regions; re-exported for convenience.
export { formatMoney } from '../regions'
