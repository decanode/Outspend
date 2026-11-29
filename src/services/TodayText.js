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
  const money = `${formatMoney(left)} left ${until}.`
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
  if (fill > 0 && percent < 1) return 'Less than 1% of your pot left'
  return `${percent}% of your pot left`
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
export const workingRows = (result) => {
  const i = result.inputs
  return [
    { label: i.basis === 'budget' ? 'Your overall budget' : 'Salary received', value: formatMoney(i.basisAmount) },
    { label: 'Spent so far', value: formatMoney(i.spent) },
    i.reservedBills > 0 && { label: 'Set aside for bills still due', value: formatMoney(i.reservedBills) },
    i.paidByTransfer > 0 && { label: 'Bills paid as transfers', value: formatMoney(i.paidByTransfer) },
    i.goals > 0 && { label: 'Set aside for goals', value: formatMoney(i.goals) },
    { label: result.left < 0 ? 'Past the plan' : 'Left', value: formatMoney(result.left < 0 ? result.shortfall : result.left) },
    { label: 'Days left, with today', value: String(result.daysLeft) },
    { label: "Today's share", value: formatMoney(result.todayAllowance) },
    { label: 'Spent today, without bills', value: formatMoney(result.spentToday) },
  ].filter(Boolean)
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
