// Pure: the gentle options offered when the period's budget is used up. Amounts come from the pot, never hard-coded.
import { formatMoney, scaled } from '../regions'

const RAISE_SHARE = 0.1
const ALLOWANCE_SHARE = 0.25

const known = (n) => typeof n === 'number' && Number.isFinite(n)

/** One friendly step for rounding, in the home currency. */
const stepSize = () => scaled(500)

/** The three ways to carry on: raise, cover the days left, keep going. null when the pot is not available. */
export const rescueOptions = (pot) => {
  if (!pot || !pot.available || !pot.inputs || !known(pot.inputs.basisAmount)) return null
  const basis = pot.inputs.basisAmount
  const step = stepSize()
  const days = Math.max(1, known(pot.daysLeft) ? pot.daysLeft : 1)
  const total = Math.max(1, known(pot.totalDays) ? pot.totalDays : days)
  const spendable = known(pot.spendable) ? pot.spendable : basis
  const left = known(pot.left) ? pot.left : 0

  const shortfall = Math.max(0, -left)
  // At least a tenth of the plan, and never less than what is missing, so the raise always helps.
  const raiseBy = Math.max(step, Math.round((basis * RAISE_SHARE) / step) * step, Math.ceil(shortfall / step) * step)
  // What can be spent each day for the days left, now and after adding `extra`. Never below zero.
  const perDay = (extra) => formatMoney(Math.max(0, Math.floor((left + extra) / days)))
  const allowance = Math.max(scaled(100), (spendable / total) * ALLOWANCE_SHARE)
  const coverBy = Math.ceil((shortfall + allowance * days) / step) * step

  return [
    {
      id: 'raise', title: "Raise this month's budget",
      detail: `Add ${formatMoney(raiseBy)}. ${perDay(0)} a day becomes ${perDay(raiseBy)} a day.`,
      newBudget: basis + raiseBy,
    },
    {
      id: 'cover', title: 'Cover the days left',
      detail: `Add ${formatMoney(coverBy)} for the days left, about ${perDay(coverBy)} a day.`,
      newBudget: basis + coverBy,
    },
    { id: 'keep', title: 'Keep going as it is', detail: 'The next period starts fresh.', newBudget: basis },
  ]
}

/** True when the real sea is a whirlpool and this period's offer has not been dismissed. */
export const shouldOfferRescue = (state, settings) => {
  if (!state || state.rawSea !== 'whirlpool') return false
  const key = state.summary && state.summary.periodKey
  return !(key && settings && settings.voyageRescueSeen === key)
}
