// The words and rows of the Today screen, built from the safeToSpend result. Pure.
// Nothing here recalculates money: every number comes from the result. Wording never shames.
import { formatMoney, spendEntries } from './Analytics'
import { KIND, effectiveKind, countsAsSpending } from './MoneyKind'
import { dateLocale, isForeignCurrency } from '../regions'

export const shortDay = (ts) => new Date(ts).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })
export const longDay = (ts) => new Date(ts).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })
export const clockTime = (ts) => new Date(ts).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })

export const periodNoun = (period) => (period.mode === 'CYCLE' ? 'pay cycle' : 'month')

/** The line under the pot. Needs an available result. */
export const potLine = (result) => {
  const { left, shortfall, overToday, daysLeft, lastDay, pot } = result
  const until = daysLeft <= 1 ? 'for today' : `until ${shortDay(lastDay)}`
  const through = daysLeft <= 1 ? 'today' : `until ${shortDay(lastDay)}`
  if (pot.mood === 'over') {
    return pot.overBecause === 'commitments'
      ? `Bills and goals need ${formatMoney(shortfall)} more than there is to plan with ${through}.`
      : `${formatMoney(shortfall)} past the plan ${through}. A new period starts fresh.`
  }
  if (pot.carefulBecause === 'empty') return `Nothing left to spend ${through}. A new period starts fresh.`
  const days = daysLeft === 1 ? '1 day' : `${daysLeft} days`
  const money = daysLeft <= 1 ? `${formatMoney(left)} left for today.` : `${formatMoney(left)} left for the next ${days} (${until}), about ${formatMoney(result.todayAllowance)} a day.`
  if (pot.carefulBecause === 'today') {
    const extra = overToday > 0 ? ` You went ${formatMoney(overToday)} past today's share, so the coming days adjust.` : ''
    return `Today's share is used up. ${money}${extra}`
  }
  if (pot.carefulBecause === 'pace') return `${money} Go gently: money is moving faster than the days.`
  return `${money} You are on track.`
}

/** N18: how full the pot is, in words. Rounds down, so it says 100% only when truly full. */
export const potShare = (result) => {
  const fill = result.pot.fill
  const percent = Math.floor(fill * 100 + 1e-9)
  if (fill > 0 && percent < 1) return 'Less than 1% of your spending money is left'
  return `${percent}% of your spending money is left`
}

/** Shown instead of the pot when there is nothing to measure against. */
export const budgetInvite = (result, salarySource) => {
  if (result.reason === 'only_category_budgets') {
    return 'Your budgets cover single categories. Add an overall budget to see what is safe to spend today.'
  }
  if (result.reason === 'salary_not_seen') {
    const from = salarySource && salarySource.merchant ? ` from ${salarySource.merchant}` : ''
    return `No salary${from} seen in this ${periodNoun(result.period)} yet. Set an overall budget to see what is safe to spend today.`
  }
  return 'Set a monthly budget to see what is safe to spend today.'
}

export const flagNotes = (result) => {
  const notes = []
  const { flags } = result
  if (flags.salaryLate) {
    notes.push(result.available
      ? `Your salary is later than usual. What is left is spread over the next ${flags.lateHorizonDays} days, up to ${shortDay(result.lastDay)}, and bills due by then are set aside.`
      : 'Your salary is later than usual.')
  }
  if (flags.partialPeriod && flags.trackingSince) {
    notes.push(`Payments are tracked from ${shortDay(flags.trackingSince)}, so earlier spending in this ${periodNoun(result.period)} is not counted.`)
  }
  return notes
}

/** The "how is this worked out" rows: [{ label, value }]. Needs an available result. */
export const workingRows = (result) => workingSteps(result).flatMap(step => step.rows)

/**
 * The same working as a short sum in three steps, in plain words:
 * [{ title, hint, rows: [{ label, value, sign: '' | '-' | '=', strong }] }]. Every figure is taken
 * from the result, and each step adds up exactly.
 */
export const workingSteps = (result) => {
  const i = result.inputs
  const bills = i.reservedBills + i.paidBills
  const everyday = Math.round((result.spendable - result.left) * 100) / 100
  const over = result.left < 0
  const days = result.daysLeft === 1 ? '1 day' : `${result.daysLeft} days`
  const one = (label, value, sign = '', strong = false) => ({ label, value: formatMoney(value), sign, strong })
  return [
    {
      title: '1. What is free for everyday spending',
      hint: 'This is your pot. Bills and goals are kept out of it first.',
      rows: [
        one(i.basis === 'budget' ? 'Your overall budget' : 'Salary received', i.basisAmount),
        bills > 0 && one('Bills, paid and still due', bills, '-'),
        i.goals > 0 && one('Goals', i.goals, '-'),
        i.invested > 0 && one('Put into investments', i.invested, '-'),
        one('Free for everyday spending', result.spendable, '=', true),
      ].filter(Boolean),
    },
    {
      title: '2. What is left of it',
      hint: 'Only everyday spending is taken off. Bill payments are already set aside above.',
      rows: [
        one('Free for everyday spending', result.spendable),
        one('Everyday spending so far', everyday, '-'),
        one(over ? 'Past the plan' : 'Left in the pot', over ? result.shortfall : result.left, '=', true),
      ],
    },
    {
      title: '3. What is safe to spend today',
      hint: result.daysLeft <= 1
        ? 'The last day, so today can use all that is left.'
        : `What there was at the start of today, shared over the ${days} left (today included).`,
      rows: [
        one("Today's share", result.todayAllowance),
        one('Spent today, bills left out', result.spentToday, '-'),
        one('Safe to spend now', result.safeToday, '=', true),
      ],
    },
  ]
}

export const paydayLine = (salary) => {
  if (!salary || salary.daysUntil > 10) return null
  if (salary.daysUntil === 0) return 'Payday is today'
  return salary.daysUntil === 1 ? 'Payday is tomorrow' : `Payday in ${salary.daysUntil} days`
}

/**
 * Today's spends, newest first: [{ t, amount }]. `amount` is what counts (your share of a split,
 * negative for a refund). Payments in another currency are listed but are not part of the total.
 */
export const todaySpends = (txs, start, end) => {
  const counted = spendEntries(txs, start, end).map(e => ({ t: e.t, amount: e.amount }))
  const foreign = txs
    .filter(t => !t.is_deleted && countsAsSpending(t) && isForeignCurrency(t) && t.timestamp >= start && t.timestamp < end)
    .map(t => ({ t, amount: effectiveKind(t) === KIND.REFUND ? -t.amount : t.amount }))
  return [...counted, ...foreign].sort((a, b) => b.t.timestamp - a.t.timestamp)
}
