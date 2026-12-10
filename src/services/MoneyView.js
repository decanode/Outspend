// Pure view logic for the Money tab: what each row says. No native or DB imports.
import { aggregateSpend, spendEntries, incomeEntries, cardSpend, utilisation, utilisationLevel } from './Analytics'
import { netWorth } from './CardDues'
import { budgetStatus, goalProgress } from './Budgets'
import { averageSurplus, makePeriod } from './Insights'
import { resolveMonthPeriod } from './PayCycle'
import { detectSalary, upcomingBills, owedByPerson } from './Planning'
import { detectSubscriptions } from './SubscriptionDetector'
import { pocketAccount } from './CashPocket'
import { formatMoney, isForeignCurrency } from '../regions'
import { formatDate } from '../utils/format'
import { categoryLabel } from '../constants/categories'

export const PREVIEW_ROWS = 3
export const TYPE_LABELS = { SAVINGS: 'Savings', WALLET: 'Wallet', CASH: 'Cash' }

/** formatMoney drops the sign; balances need it. */
export const signedMoney = (n, code = null) => `${n < 0 ? '−' : ''}${formatMoney(n, code)}`

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export const preview = (items, expanded, size = PREVIEW_ROWS) => ({
  shown: expanded ? items : items.slice(0, size),
  more: items.length > size,
})

/**
 * N21: what moved through each account and card in the current pay cycle (or month). Spending and
 * income follow the same rules as every other total, so transfers and card bill payments are neither.
 * Returns { label, byId: { id: { spent, received, count, line } }, unlinked }.
 */
export const accountActivity = ({ txs, salarySource = null, now = Date.now() }) => {
  const period = resolveMonthPeriod(now, salarySource, txs, (ts) => makePeriod('MONTH', ts), now)
  const label = period.mode === 'CYCLE' ? 'This pay cycle' : 'This month'
  const byId = {}
  const of = (t) => t.account_id || t.card_id
  const entry = (id) => (byId[id] = byId[id] || { spent: 0, received: 0, count: 0 })
  let unlinked = 0
  for (const t of txs) {
    if (t.is_deleted || t.timestamp < period.start || t.timestamp >= period.end) continue
    if (of(t)) entry(of(t)).count += 1
    else if (!t.to_account_id && t.raw_text) unlinked += 1
  }
  const home = txs.filter(t => !isForeignCurrency(t))
  for (const e of spendEntries(home, period.start, period.end)) if (of(e.t)) entry(of(e.t)).spent += e.amount
  for (const e of incomeEntries(home, period.start, period.end)) if (of(e.t)) entry(of(e.t)).received += e.amount
  for (const a of Object.values(byId)) {
    a.line = [
      `${label}: ${signedMoney(Math.round(a.spent * 100) / 100)} spent`,
      a.received > 0 ? `${formatMoney(Math.round(a.received * 100) / 100)} income` : null,
      plural(a.count, 'payment'),
    ].filter(Boolean).join(', ')
  }
  return { label, byId, unlinked }
}

/** The line under an account. tone: 'good' | 'alert' | 'mute' */
export const accountStatus = (account, { check, isPocket, balance }) => {
  if (account.type === 'CASH') {
    if (balance < 0) return { tone: 'alert', text: 'More cash spent than the app saw come in. Count your cash.' }
    return { tone: 'mute', text: isPocket ? 'Cash pocket. ATM withdrawals go here' : 'Cash' }
  }
  if (account.no_balance) return { tone: 'mute', text: 'Balance not set, so it is not in your total' }
  const status = check ? check.status : 'none'
  if (status === 'match') return { tone: 'good', text: 'Matches your last bank SMS' }
  if (status === 'gap') {
    return { tone: 'alert', text: `Bank SMS is ${formatMoney(Math.abs(check.gap))} ${check.gap > 0 ? 'higher' : 'lower'} than the app` }
  }
  if (status === 'older') return { tone: 'mute', text: 'You set this after the last bank SMS balance' }
  if (status === 'ambiguous') return { tone: 'mute', text: 'Not checked: another account or card has the same last 4 digits' }
  return { tone: 'mute', text: `${TYPE_LABELS[account.type] || 'Account'}${account.last4 ? ` ending ${account.last4}` : ''}` }
}

export const cardStatus = ({ estimated, outstanding, level }) => {
  if (level === 'critical' || level === 'warning') {
    const words = level === 'critical' ? 'Limit almost reached' : 'Close to the limit'
    return { tone: 'alert', text: estimated ? `${words}. Due is an estimate` : words }
  }
  if (estimated) return { tone: 'mute', text: 'Estimate from your messages' }
  return { tone: 'mute', text: outstanding < 0 ? 'Paid ahead' : 'Counted from the due you entered' }
}

/** What a card shows as its amount: owed is negative money. */
export const dueAmount = (outstanding) => ({
  text: outstanding > 0 ? `−${formatMoney(outstanding)}` : outstanding < 0 ? `+${formatMoney(outstanding)}` : formatMoney(0),
  tone: outstanding > 0 ? 'alert' : outstanding < 0 ? 'good' : 'ink',
})

/** Hero total plus account and card rows. All inputs are plain objects; txs = every live balance row. */
export const moneySummary = ({ accounts, cards, txs, checks = [], pocketId = null, passing = [], now = Date.now() }) => {
  const worth = netWorth({ accounts, cards, txs, passing })
  const balances = new Map(worth.balances.map(b => [b.id, b.balance]))
  const checkById = new Map(checks.map(c => [c.accountId, c]))
  const dues = new Map(worth.cardDues.map(d => [d.id, d]))
  const pocket = pocketAccount(accounts, pocketId)
  const rank = (a) => (pocket && a.id === pocket.id ? 1 : a.type === 'CASH' ? 2 : 0)

  const accountRows = [...accounts].sort((a, b) => rank(a) - rank(b)).map(a => {
    const balance = balances.get(a.id) || 0
    const check = checkById.get(a.id) || null
    const isPocket = !!pocket && pocket.id === a.id
    return { id: a.id, account: a, balance, check, isPocket, status: accountStatus(a, { check, isPocket, balance }) }
  })
  const cardRows = cards.map(c => {
    const due = dues.get(c.id)
    const spend = cardSpend(c, txs, now)
    const ratio = utilisation(spend, c.limit)
    const level = utilisationLevel(ratio)
    return { id: c.id, card: c, due, spend, ratio, level, status: cardStatus({ ...due, level }) }
  })
  const unmatched = new Set(worth.unmatchedIds)
  return {
    total: worth.total,
    // Nothing to add up yet: no balance was typed and nothing is owed. A zero here would be untrue.
    totalUnknown: worth.total === 0 && accounts.some(a => a.no_balance) && !accounts.some(a => !a.no_balance && a.type !== 'CASH'),
    heldForLender: worth.heldForLender,
    heldDeducted: worth.heldDeducted,
    accountRows,
    cardRows,
    unmatchedCash: worth.unmatchedCash,
    unmatched: txs.filter(t => unmatched.has(t.id)).sort((a, b) => b.timestamp - a.timestamp),
    hasForeign: txs.some(t => !t.is_deleted && isForeignCurrency(t)),
  }
}

const BUDGET_WORDS = { ok: 'On track', warning: 'Close to the limit', over: 'Over budget' }

/** Overall cap first, then categories (fullest first). Budgets run per pay cycle once salary is confirmed. */
export const budgetView = ({ budgets, txs, salarySource, now = Date.now() }) => {
  const period = resolveMonthPeriod(now, salarySource, txs, (ts) => makePeriod('MONTH', ts), now)
  const onCycle = period.mode === 'CYCLE'
  const status = budgetStatus(budgets, aggregateSpend(txs, period.start, period.end), period.end, now)
  const rows = [status.overall, ...status.categories].filter(Boolean).map(b => {
    const overall = !!status.overall && b.id === status.overall.id
    return {
      id: b.id,
      title: overall ? (onCycle ? 'Cycle cap' : 'Monthly cap') : categoryLabel(b.category),
      left: b.remaining < 0 ? `${formatMoney(b.remaining)} over` : `${formatMoney(b.remaining)} left`,
      detail: `${BUDGET_WORDS[b.level]}. Spent ${formatMoney(b.spent)} of ${formatMoney(b.amount)}`,
      allowance: overall && b.level !== 'over'
        ? `You can spend about ${formatMoney(Math.round(b.dailyAllowance))} a day for the next ${plural(status.daysLeft, 'day')}.`
        : null,
      ratio: b.ratio,
      level: b.level,
    }
  })
  return { title: onCycle ? 'Budgets this pay cycle' : 'Budgets this month', rows }
}

export const goalView = (goal, surplus, now = Date.now()) => {
  const p = goalProgress(goal, surplus, now)
  let message
  if (p.done) message = 'Goal reached'
  else if (p.overdue) message = `Target date passed with ${formatMoney(p.remaining)} still to go.`
  else {
    const pace = surplus > 0
      ? `You typically keep about ${formatMoney(Math.round(surplus))} a month, so you are ${p.onTrack ? 'on track' : 'behind'}.`
      : 'Add income and spending history to see if you are on track.'
    message = `${formatMoney(Math.ceil(p.requiredPerMonth))} a month needed until ${formatDate(goal.target_date)}. ${pace}`
  }
  return {
    pct: p.pct,
    done: p.done,
    title: p.done ? `${goal.name} is fully saved` : `${goal.name} is ${p.pct}% there`,
    saved: `${formatMoney(goal.saved_amount)} of ${formatMoney(goal.target_amount)}`,
    message,
  }
}

export const ordinal = (n) => {
  const teen = n % 100 >= 11 && n % 100 <= 13
  return `${n}${teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`
}

/** Payday, bills and typical surplus. Payments in other currencies are left out of salary and surplus. */
export const planInsights = ({ txs, subs, now = Date.now() }) => {
  const home = txs.filter(t => !isForeignCurrency(t))
  const salary = detectSalary(home, now)
  return {
    surplus: averageSurplus(home, now),
    bills: upcomingBills(subs, now),
    payday: salary ? {
      title: salary.daysUntil === 0 ? 'Payday is today' : salary.daysUntil === 1 ? 'Payday is tomorrow' : `Payday in ${salary.daysUntil} days`,
      detail: `About ${formatMoney(Math.round(salary.amount))} from ${salary.merchant}, around the ${ordinal(salary.day)} of each month.`,
    } : null,
  }
}

/** Subscription suggestions. Other-currency charges are left out: a subscription is a home-currency amount. */
export const suggestionsFrom = (txs, options) => detectSubscriptions(txs.filter(t => !isForeignCurrency(t)), options)

/**
 * Open splits per person, one amount per currency (never added across currencies).
 * foreignTxs: transactions that carry a currency; a split of any other payment is in home money.
 */
export const owedView = (splits, foreignTxs = []) => {
  const currencyOf = new Map(foreignTxs.filter(isForeignCurrency).map(t => [t.id, t.currency]))
  const groups = new Map()
  for (const s of splits) {
    const code = currencyOf.get(s.transaction_id) || null
    if (!groups.has(code)) groups.set(code, [])
    groups.get(code).push(s)
  }
  const people = new Map()
  let homeTotal = 0
  // Home money first, so people are ordered by what they owe in it.
  for (const code of [...groups.keys()].sort((a, b) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))) {
    const owed = owedByPerson(groups.get(code))
    if (code === null) homeTotal = owed.total
    for (const p of owed.people) {
      const key = p.person.toLowerCase()
      const entry = people.get(key) || { person: p.person, count: 0, amounts: [] }
      entry.count += p.count
      entry.amounts.push({ currency: code, owed: p.owed })
      people.set(key, entry)
    }
  }
  const list = [...people.values()].map(p => ({
    ...p,
    amountText: p.amounts.map(a => formatMoney(a.owed, a.currency)).join(' and '),
    countText: plural(p.count, 'payment'),
  }))
  return { people: list, homeTotal }
}
