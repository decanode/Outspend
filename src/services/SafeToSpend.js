// N1 "safe to spend today" and N2 the pot. Pure: pass plain objects, get structured data back.
//
// The pot shows ONE thing: how much of this period's flexible money (what is free for everyday
// spending after bills and goal savings) is still unspent. The number inside it is today's share
// of that same money, less what was spent today. When today's share is used up the number is 0
// and the mood is never 'on_track', even if the pot still has money for later days.

import { aggregateSpend, spendEntries, investedTotal } from './Analytics'
import { OVERALL, goalProgress } from './Budgets'
import { countedAmount } from './MoneyKind'
import { resolveMonthPeriod, isSalaryCredit, cycleLength } from './PayCycle'
import { makePeriod } from './Insights'
import { currencyInfo, homeCurrency } from '../regions'
import { billsForPeriod } from './BillMatch'
import { dayNumber, startOfDay, addDays, endDayNumber, firstCapturedDay, isPartialPeriod } from './DayMath'

/** How far the money share may trail the days share before the mood turns to "careful". */
export const PACE_TOLERANCE = 0.1
/** While the salary is late, the money has to last at least this many days from today. */
export const LATE_SALARY_HORIZON_DAYS = 7

const factor = () => Math.pow(10, currencyInfo(homeCurrency()).decimals)
const round = (v) => Math.round(v * factor()) / factor() + 0 // + 0 turns -0 into 0
const floor = (v) => Math.floor(v * factor() + 1e-6) / factor()

const dailyShare = (left, daysLeft) => (left > 0 ? floor(left / daysLeft) : 0)

/**
 * fill: 0..1, share of the flexible money still unspent.
 * timeShare: 0..1, share of the period's days still to come (today included).
 * mood: 'on_track' | 'careful' | 'over'. overBecause: 'spending' | 'commitments' | null.
 * carefulBecause: 'empty' (nothing left for the period) | 'pace' (money is going faster than the
 * days) | 'today' (only today's amount is used up) | null.
 */
export const potState = ({ left, spendable, daysLeft, totalDays, safeToday }) => {
  // left can only exceed spendable when refunds outweigh everyday spending: the pot is then full.
  let fill = 0
  if (left > 0) fill = spendable > left ? left / spendable : 1
  const timeShare = totalDays > 0 ? Math.min(1, daysLeft / totalDays) : 1
  let carefulBecause = null
  if (left === 0) carefulBecause = 'empty'
  else if (fill + PACE_TOLERANCE < timeShare) carefulBecause = 'pace'
  else if (safeToday <= 0) carefulBecause = 'today'
  let mood = carefulBecause ? 'careful' : 'on_track'
  if (left < 0) {
    mood = 'over'
    carefulBecause = null
  }
  // 'commitments': bills and goals alone use up the whole basis; nothing was ever free to spend.
  let overBecause = null
  if (mood === 'over') overBecause = spendable <= 0 ? 'commitments' : 'spending'
  return { fill, timeShare, mood, overBecause, carefulBecause }
}

/**
 * todayNet: today's everyday spending (bill payments left out), negative when refunds are larger.
 * Today's allowance comes from the money there was at the start of today. A refund bigger than
 * today's spending is not handed to today alone: it is in `left`, so it spreads over the days.
 */
const dayFigures = ({ left, todayNet, spendable, daysLeft, totalDays }) => {
  const spentToday = round(Math.max(0, todayNet))
  const todayAllowance = dailyShare(round(left + spentToday), daysLeft)
  const safeToday = Math.max(0, round(todayAllowance - spentToday))
  return {
    todayAllowance,
    spentToday,
    overToday: Math.max(0, round(spentToday - todayAllowance)),
    safeToday,
    left,
    shortfall: left < 0 ? -left : 0,
    pot: potState({ left, spendable, daysLeft, totalDays, safeToday }),
  }
}

/** Salary actually received from the confirmed source inside the period (0 if none seen). */
export const salaryInPeriod = (txs, source, period) =>
  txs
    .filter(t => isSalaryCredit(t, source) && t.timestamp >= period.start && t.timestamp < period.end)
    .reduce((s, t) => s + countedAmount(t), 0)

const chooseBasis = (txs, budgets, salarySource, period) => {
  const cap = budgets.find(b => b.category === OVERALL && b.amount > 0)
  if (cap) return { basis: 'budget', amount: cap.amount, budgetId: cap.id }
  const salary = salaryInPeriod(txs, salarySource, period)
  if (salary > 0) return { basis: 'salary', amount: salary, budgetId: null }
  let reason = 'no_budget_or_salary'
  if (salarySource && salarySource.key) reason = 'salary_not_seen'
  else if (budgets.some(b => b.category !== OVERALL && b.amount > 0)) reason = 'only_category_budgets'
  return { basis: null, reason }
}

const goalReserve = (goals, now) =>
  goals
    .map(g => ({ id: g.id, name: g.name, amount: round(goalProgress(g, 0, now).requiredPerMonth) }))
    .filter(g => g.amount > 0)

/**
 * input: {
 *   txs: ALL plain transactions (salary and bill history are needed),
 *   budgets, goals, subscriptions: plain records,
 *   salarySource: settings.salarySource,
 *   now,
 * }
 * See docs/redesign/LOGIC.md for the formulas and the shape of the result.
 */
export const safeToSpend = ({ txs, budgets = [], goals = [], subscriptions = [], salarySource = null, now = Date.now() }) => {
  const resolved = resolveMonthPeriod(now, salarySource, txs, (ts) => makePeriod('MONTH', ts), now)
  const startDay = dayNumber(resolved.start)
  const today = dayNumber(now)
  // PayCycle ends a late cycle tomorrow, which would offer all the money today: use a rolling horizon.
  const salaryLate = resolved.mode === 'CYCLE' && !!resolved.open && today - startDay >= cycleLength(resolved.anchors)
  const period = salaryLate
    ? { ...resolved, end: Math.max(resolved.end, addDays(now, LATE_SALARY_HORIZON_DAYS)) }
    : resolved
  const daysLeft = Math.max(1, endDayNumber(period.end) - today)
  const totalDays = Math.max(daysLeft, endDayNumber(period.end) - startDay)
  const trackingSince = firstCapturedDay(txs, now)
  const spent = round(aggregateSpend(txs, period.start, period.end).total)

  const bills = billsForPeriod(subscriptions, txs, period, now)
  // Today's spending without bill payments: those were set aside before today started.
  const todayStart = startOfDay(now)
  const tomorrow = addDays(now, 1)
  const billsPaidToday = bills.bills
    .filter(b => b.status === 'paid' && b.paidAt >= todayStart && b.paidAt < tomorrow)
    .reduce((s, b) => s + b.counted, 0)
  const netToday = spendEntries(txs, todayStart, tomorrow).reduce((s, e) => s + e.amount, 0)
  // never more than the period's own spending, which cannot go below zero
  const todayNet = Math.min(round(netToday - billsPaidToday), spent)
  const common = {
    period: { mode: period.mode, start: period.start, end: period.end, open: !!period.open },
    daysLeft,
    totalDays,
    lastDay: addDays(now, daysLeft - 1),
    spent,
    spentToday: round(Math.max(0, todayNet)),
    spentTodayTotal: round(aggregateSpend(txs, todayStart, tomorrow).total),
    billsPaidToday: round(billsPaidToday),
    todayNet,
    bills: bills.bills,
    ignoredBills: bills.ignored,
    flags: {
      trackingSince,
      partialPeriod: isPartialPeriod(period, trackingSince),
      salaryLate,
      lateHorizonDays: salaryLate ? daysLeft : null,
    },
  }

  const chosen = chooseBasis(txs, budgets, salarySource, period)
  if (!chosen.basis) {
    return { ...common, available: false, reason: chosen.reason, safeToday: null, todayAllowance: null, overToday: null, left: null, spendable: null, shortfall: null, pot: null, inputs: null }
  }

  const goalItems = goalReserve(goals, now)
  const goalTotal = round(goalItems.reduce((s, g) => s + g.amount, 0))
  const reservedBills = round(bills.reserved)
  const paidByTransfer = round(bills.paidByTransfer)
  const paidBills = round(bills.paidInSpend + bills.paidByTransfer)
  // Money invested is not spending, but it has left the salary, so it is not free to spend. A budget
  // caps spending only. An investment already counted as a paid bill is not taken off again.
  const billTx = new Set(bills.bills.map(b => b.paidTxId).filter(Boolean))
  const invested = chosen.basis === 'salary'
    ? round(investedTotal(txs.filter(t => !billTx.has(t.id)), period.start, period.end))
    : 0
  // Bills paid as transfers are not in `spent`, so they are taken off here, exactly once.
  const left = round(chosen.amount - spent - reservedBills - paidByTransfer - goalTotal - invested)
  // Paid and unpaid bills are both excluded, so paying a bill does not move the pot.
  const spendable = round(chosen.amount - goalTotal - reservedBills - paidBills - invested)

  return {
    ...common,
    available: true,
    reason: null,
    ...dayFigures({ left, todayNet, spendable, daysLeft, totalDays }),
    spendable,
    inputs: {
      basis: chosen.basis,
      basisAmount: chosen.amount,
      budgetId: chosen.budgetId,
      spent,
      reservedBills,
      paidBills,
      paidByTransfer,
      invested,
      goals: goalTotal,
      goalItems,
    },
  }
}

/**
 * The result as it would be after `amount` more (home currency, your share, dated today, not a
 * bill payment). For the quick add preview. Returns { todayAllowance, spentToday, overToday,
 * safeToday, left, shortfall, pot } or null.
 */
export const previewSpend = (result, amount) => {
  if (!result || !result.available) return null
  const extra = amount > 0 ? amount : 0
  const { daysLeft, totalDays, spendable } = result
  return dayFigures({ left: round(result.left - extra), todayNet: round(result.todayNet + extra), spendable, daysLeft, totalDays })
}
