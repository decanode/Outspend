// N23 Voyage: the user's money as a boat at sea. Pure: no native or DB imports. See docs/redesign/LOGIC.md.
//
//   the boat      = net worth (savings and cash, manual assets, less loans still owed, less card dues)
//   a hole        = one open loan; its size follows the EMI, how fast water comes in follows the interest
//   the patch     = how much of the loan is behind the user (boards, then a seal when it ends)
//   the sea       = this period's spending against the same flexible money the pot uses
//   the chest     = the share of that money still left
//
// The caller (Phase 6) feeds the sea from safeToSpend(): budget = the flexible money (`spendable`) and
// spent = what was spent of it, so the pot and the sea can never disagree. Nothing here reads a clock
// or a database: `now` is passed in.
import { scaled } from '../regions'

const DAY = 24 * 60 * 60 * 1000
const MONTH = 30.4375 * DAY
const SALVAGE_DAYS = 3
export const HYSTERESIS = 0.9 // a boat is lost only when net worth falls below 90% of its tier's threshold
export const MAX_SHOWN_HOLES = 3

export const TIER_NAMES = ['Log raft', 'Coracle', 'Paddle boat', 'Sail dinghy', 'Motor boat', 'Fishing trawler', 'Dhow', 'Cabin cruiser', 'Yacht', 'Superyacht', 'Cruise liner']
// Net worth needed for tiers 1 to 10, in rupees. They go through scaled(), so no currency is hard-coded in the logic.
export const TIER_INR = [25000, 100000, 500000, 1000000, 2500000, 5000000, 7500000, 10000000, 50000000, 100000000]

const known = (n) => n !== null && n !== undefined && Number.isFinite(n)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const money = (v) => Math.round(v * 100) / 100 + 0

/** Net worth needed for a tier (1 to 10), in the home currency. Tier 0 has none. */
export const tierThreshold = (tier) => (tier >= 1 && tier <= 10 ? scaled(TIER_INR[tier - 1]) : null)

/** The tier a net worth reaches on its own: at the threshold, not before. Below tier 1 or negative is 0. */
export const tierFor = (netWorth) => {
  let tier = 0
  for (let t = 1; t <= 10; t++) if (netWorth >= tierThreshold(t)) tier = t
  return tier
}

/**
 * Move up at once, move down only when net worth is below 90% of the current tier's threshold, so a
 * small dip around a threshold does not flip the boat back and forth.
 */
export const settleTier = (netWorth, previousTier) => {
  const raw = tierFor(netWorth)
  if (!known(previousTier) || previousTier < 1 || raw >= previousTier) return raw
  const held = clamp(Math.round(previousTier), 1, 10)
  return netWorth < tierThreshold(held) * HYSTERESIS ? raw : held
}

const isOpen = (loan, now) => !loan.closed_at && !(known(loan.end_date) && loan.end_date + DAY < now)

/**
 * What is still owed on a loan. The lender's statement figure wins. Without it, from the EMI, the months
 * left and the rate: EMI * (1 - (1 + i)^-n) / i, or EMI * n when the rate is zero or unknown.
 * Returns { value, estimated, unknown }: value is null when there is nothing to work from.
 */
export const estimateOwed = (loan, now = Date.now()) => {
  // A statement figure reduced by payments the user linked can still be partly a guess: the caller says so.
  if (known(loan.owed)) return { value: money(Math.max(0, loan.owed)), estimated: !!loan.owedIsEstimate, unknown: false }
  if (!(loan.emi_amount > 0) || !known(loan.end_date)) return { value: null, estimated: true, unknown: true }
  const n = Math.max(0, Math.ceil((loan.end_date - now) / MONTH))
  const rate = known(loan.interest_rate) && loan.interest_rate > 0 ? loan.interest_rate : 0
  const i = rate / 12 / 100
  const value = i > 0 ? (loan.emi_amount * (1 - Math.pow(1 + i, -n))) / i : loan.emi_amount * n
  return { value: money(value), estimated: true, unknown: false }
}

/** How much of the loan is behind the user, 0 to 1. The principal paid wins; else the share of the tenure that has passed. */
export const patchProgress = (loan, owed, now = Date.now()) => {
  if (loan.borrowed > 0 && known(loan.owed)) return { value: clamp(1 - Math.max(0, loan.owed) / loan.borrowed, 0, 1), known: true }
  if (known(loan.started_at) && known(loan.end_date) && loan.end_date > loan.started_at) {
    return { value: clamp((now - loan.started_at) / (loan.end_date - loan.started_at), 0, 1), known: true }
  }
  return { value: 0, known: false }
}

const holeFor = (loan, income, now) => {
  const emi = loan.emi_amount > 0 ? loan.emi_amount : 0
  const ratio = income > 0 ? emi / income : emi > 0 ? 1 : 0
  const owed = estimateOwed(loan, now)
  const progress = patchProgress(loan, owed, now)
  const rate = known(loan.interest_rate) ? loan.interest_rate : null
  return {
    id: loan.id,
    lender: loan.lender || '',
    emi,
    radius: clamp(3 + 34 * Math.sqrt(ratio), 3, 20),
    jetPressure: rate === null ? 0.5 : clamp(rate / 20, 0.15, 1), // 20% a year and above is the fiercest jet
    patchProgress: progress.value,
    progressKnown: progress.known,
    stage: Math.min(4, Math.floor(progress.value * 5 + 1e-9)), // boards nailed on: 0 to 4. A closed loan is sealed (stage 5).
    owed: owed.value,
    estimated: owed.estimated,
    owedUnknown: owed.unknown,
    inCardDues: !!loan.card_id && loan.in_card_dues !== false,
  }
}

/** The sea, before gentle mode. budget is the flexible money for the period; null means there is none to measure. */
export const seaFor = ({ budget, spent, dayOfPeriod, daysInPeriod }) => {
  if (!known(budget) || budget <= 0) return { sea: spent > 0 && known(budget) ? 'whirlpool' : 'calm', used: 0, pace: 0, noBudget: !known(budget) }
  const used = Math.max(0, spent) / budget
  const day = clamp(dayOfPeriod, 1, Math.max(1, daysInPeriod))
  const pace = used / (day / Math.max(1, daysInPeriod))
  let sea
  if (used >= 1) sea = 'whirlpool'
  else if (used >= 0.9) sea = 'storm_warning'
  else if (pace < 0.85) sea = 'calm'
  else if (pace < 1.05) sea = 'breezy'
  else sea = 'choppy'
  return { sea, used, pace, noBudget: false }
}

const capGentle = (sea) => (sea === 'storm_warning' || sea === 'whirlpool' ? 'choppy' : sea)

/**
 * input: {
 *   income,            monthly take-home (0 when not known)
 *   budget, spent,     the flexible money for the period and what was spent of it (EMIs, transfers and
 *                      investments already left out by the caller)
 *   dayOfPeriod, daysInPeriod,
 *   accountsNet,       netWorth().total from CardDues: bank and cash balances less card dues
 *   assetsTotal,       totalAssets() of the manual assets
 *   loans,             plain loan rows, each with `owed` (the lender figure now, or null)
 *   previousTier, gentle, now, periodKey, periodStart,
 *   previous,          the summary saved after the last call: { periodKey, loanIds, rawSea, salvageUntil }
 * }
 * Returns the state described in the comments below; `summary` is what to save for next time.
 */
export const deriveVoyageState = (input) => {
  const {
    income = 0, budget = null, spent = 0, dayOfPeriod = 1, daysInPeriod = 30,
    accountsNet = 0, assetsTotal = 0, loans = [], previousTier = null, gentle = true,
    now = Date.now(), periodKey = null, periodStart = null, previous = null,
  } = input

  const open = loans.filter(l => isOpen(l, now))
  const holes = open.map(l => holeFor(l, income, now)).sort((a, b) => b.radius - a.radius)
  // A loan paid through a card is already inside that card's dues, so it is not taken off again.
  const loansOwed = money(holes.filter(h => !h.inCardDues).reduce((s, h) => s + (h.owed || 0), 0))
  const netWorth = money(accountsNet + assetsTotal - loansOwed)

  const tier = settleTier(netWorth, previousTier)
  const next = tier < 10 ? tier + 1 : null
  const floor = tier >= 1 ? tierThreshold(tier) : 0
  const ceiling = next ? tierThreshold(next) : null

  const emiTotal = money(holes.reduce((s, h) => s + h.emi, 0))
  const emiRatio = income > 0 ? emiTotal / income : emiTotal > 0 ? 1 : 0
  const { sea: rawSea, used, pace, noBudget } = seaFor({ budget, spent, dayOfPeriod, daysInPeriod })
  const seaState = gentle ? capGentle(rawSea) : rawSea

  const rolled = !!(previous && previous.periodKey && periodKey && previous.periodKey !== periodKey)
  let salvageUntil = previous && known(previous.salvageUntil) && previous.salvageUntil > now ? previous.salvageUntil : null
  if (rolled && previous.rawSea === 'whirlpool' && known(periodStart)) salvageUntil = periodStart + SALVAGE_DAYS * DAY

  const openIds = new Set(holes.map(h => h.id))
  const events = []
  if (known(previousTier) && previousTier >= 0 && tier > previousTier) events.push({ type: 'tierUp', from: previousTier, to: tier })
  if (known(previousTier) && previousTier >= 0 && tier < previousTier) events.push({ type: 'tierDown', from: previousTier, to: tier })
  for (const id of (previous && previous.loanIds) || []) {
    if (!openIds.has(id)) events.push({ type: 'loanClosed', loanId: id, lender: (loans.find(l => l.id === id) || {}).lender || '' })
  }
  if (rolled) events.push({ type: 'monthRollover' })

  return {
    tier, tierName: TIER_NAMES[tier], nextTier: next, nextTierName: next ? TIER_NAMES[next] : null,
    toNext: ceiling === null ? 0 : money(Math.max(0, ceiling - netWorth)),
    progressToNext: ceiling === null ? 1 : clamp((netWorth - floor) / (ceiling - floor), 0, 1),
    netWorth, accountsNet: money(accountsNet), assetsTotal: money(assetsTotal), loansOwed,
    loansEstimated: holes.some(h => h.estimated && !h.inCardDues), // some owed figures are estimates, so the net worth is too
    holes, hiddenHoles: Math.max(0, holes.length - MAX_SHOWN_HOLES),
    emiTotal, emiRatio,
    leaksInCalm: emiRatio >= 1, // the EMIs eat all the income: the hull leaks even in a calm sea
    seaState, rawSea,
    sinking: rawSea === 'whirlpool' && !gentle,
    used, pace, noBudget,
    coins: known(budget) && budget > 0 ? clamp((budget - Math.max(0, spent)) / budget, 0, 1) : 0,
    builderMode: holes.length > 0 ? 'repairing' : 'idle',
    salvage: salvageUntil !== null, salvageUntil,
    events,
    summary: { periodKey, loanIds: [...openIds], rawSea, salvageUntil },
  }
}
