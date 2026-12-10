// N23 Voyage: the pure state function. Every figure and name here is made up.
import {
  deriveVoyageState, tierFor, settleTier, tierThreshold, estimateOwed, patchProgress, seaFor,
  TIER_NAMES, TIER_INR, MAX_SHOWN_HOLES,
} from '../src/services/Voyage'
import { setRegion, scaled } from '../src/regions'

const DAY = 86400000
const MONTH = 30.4375 * DAY
const NOW = new Date(2026, 11, 10, 12, 0).getTime()
const THR = (t) => tierThreshold(t)

beforeAll(() => setRegion('IN'))

const loan = (extra = {}) => ({ id: 'l1', lender: 'Example Lender', emi_amount: 10000, owed: 500000, end_date: NOW + 24 * MONTH, started_at: NOW - 12 * MONTH, borrowed: 800000, interest_rate: 9, closed_at: null, card_id: null, in_card_dues: null, ...extra })
const state = (extra = {}) => deriveVoyageState({
  income: 100000, budget: 30000, spent: 9000, dayOfPeriod: 10, daysInPeriod: 30, accountsNet: 0, assetsTotal: 0, loans: [], previousTier: null, gentle: false, now: NOW, ...extra,
})

describe('tiers', () => {
  test('the thresholds are the ones asked for, in rupees', () => {
    expect(TIER_INR).toEqual([25000, 100000, 500000, 1000000, 2500000, 5000000, 7500000, 10000000, 50000000, 100000000])
    expect(TIER_NAMES).toHaveLength(11)
    expect(TIER_NAMES[0]).toBe('Log raft')
    expect(TIER_NAMES[6]).toBe('Dhow')
    expect(TIER_NAMES[10]).toBe('Cruise liner')
  })

  test('every boundary: one less stays below, the threshold itself moves up at once', () => {
    for (let t = 1; t <= 10; t++) {
      expect(tierFor(THR(t) - 1)).toBe(t - 1)
      expect(tierFor(THR(t))).toBe(t)
      expect(tierFor(THR(t) + 1)).toBe(t)
    }
  })

  test('below the first threshold, zero and negative are all the log raft', () => {
    expect(tierFor(24999)).toBe(0)
    expect(tierFor(0)).toBe(0)
    expect(tierFor(-1)).toBe(0)
    expect(tierFor(-5000000)).toBe(0)
  })

  test('thresholds go through scaled(), so another country scales them', () => {
    expect(tierThreshold(1)).toBe(scaled(25000))
    setRegion('US')
    expect(tierThreshold(1)).toBe(scaled(25000))
    expect(tierThreshold(1)).toBeLessThan(25000)
    expect(tierFor(tierThreshold(5))).toBe(5)
    setRegion('IN')
    expect(tierThreshold(1)).toBe(25000)
    expect(tierThreshold(0)).toBeNull()
    expect(tierThreshold(11)).toBeNull()
  })
})

describe('hysteresis', () => {
  test('a rise shows at once', () => {
    expect(settleTier(THR(4), 3)).toBe(4)
    expect(settleTier(THR(8), 2)).toBe(8)
  })

  test('a dip below the threshold keeps the boat until 90% of it is gone', () => {
    expect(settleTier(THR(5) - 1, 5)).toBe(5)
    expect(settleTier(THR(5) * 0.9, 5)).toBe(5) // exactly 90% still holds
    expect(settleTier(THR(5) * 0.9 - 1, 5)).toBe(4) // below it, the boat drops to what net worth earns
    expect(settleTier(THR(5) * 0.95, 5)).toBe(5)
  })

  test('a big fall can drop several tiers at once', () => {
    expect(settleTier(THR(3), 8)).toBe(3)
    expect(settleTier(-100, 6)).toBe(0)
  })

  test('first time (no earlier tier) and the raft never need hysteresis', () => {
    expect(settleTier(THR(6), null)).toBe(6)
    expect(settleTier(THR(6), undefined)).toBe(6)
    expect(settleTier(10, 0)).toBe(0)
    expect(settleTier(THR(1), 0)).toBe(1)
  })

  test('an out-of-range earlier tier cannot break it', () => {
    expect(settleTier(THR(10), 99)).toBe(10)
    expect(settleTier(THR(10) * 0.5, 99)).toBe(tierFor(THR(10) * 0.5))
  })

  test('the state uses it: the same net worth keeps a held boat but gives a new one a lower boat', () => {
    const dip = THR(6) - 1000
    expect(state({ accountsNet: dip, previousTier: 6 }).tier).toBe(6)
    expect(state({ accountsNet: dip, previousTier: null }).tier).toBe(5)
  })
})

describe('what is still owed', () => {
  test('the lender statement figure wins and is not an estimate', () => {
    expect(estimateOwed(loan({ owed: 123456.789 }), NOW)).toEqual({ value: 123456.79, estimated: false, unknown: false })
    expect(estimateOwed(loan({ owed: 0 }), NOW)).toMatchObject({ value: 0, estimated: false })
    expect(estimateOwed(loan({ owed: -50 }), NOW).value).toBe(0)
  })

  test('without it, EMI times months left, with interest taken into account', () => {
    const l = loan({ owed: null, emi_amount: 10000, end_date: NOW + 12 * MONTH, interest_rate: 12 })
    const r = estimateOwed(l, NOW)
    expect(r.estimated).toBe(true)
    expect(r.value).toBeCloseTo(112550.77, 0) // 10000 * (1 - 1.01^-12) / 0.01
  })

  test('a zero or unknown rate is simply EMI times months', () => {
    const base = { owed: null, emi_amount: 10000, end_date: NOW + 12 * MONTH }
    expect(estimateOwed(loan({ ...base, interest_rate: 0 }), NOW).value).toBe(120000)
    expect(estimateOwed(loan({ ...base, interest_rate: null }), NOW).value).toBe(120000)
    expect(estimateOwed(loan({ ...base, interest_rate: undefined }), NOW).value).toBe(120000)
  })

  test('nothing to work from is unknown, not zero', () => {
    expect(estimateOwed(loan({ owed: null, end_date: null }), NOW)).toEqual({ value: null, estimated: true, unknown: true })
    expect(estimateOwed(loan({ owed: null, emi_amount: null }), NOW).unknown).toBe(true)
  })

  test('the last month counts as one month', () => {
    expect(estimateOwed(loan({ owed: null, end_date: NOW + 5 * DAY, interest_rate: 0 }), NOW).value).toBe(10000)
  })
})

describe('how much of a loan is behind the user', () => {
  test('principal paid wins when both figures are known', () => {
    expect(patchProgress(loan({ borrowed: 1000000, owed: 250000 }), null, NOW)).toEqual({ value: 0.75, known: true })
  })

  test('otherwise the share of the tenure that has passed', () => {
    const l = loan({ owed: null, borrowed: null, started_at: NOW - 10 * MONTH, end_date: NOW + 30 * MONTH })
    expect(patchProgress(l, null, NOW).value).toBeCloseTo(0.25, 5)
    expect(patchProgress(l, null, NOW).known).toBe(true)
  })

  test('not known is zero and says so; it never goes outside 0 to 1', () => {
    expect(patchProgress(loan({ owed: null, borrowed: null, started_at: null }), null, NOW)).toEqual({ value: 0, known: false })
    expect(patchProgress(loan({ borrowed: 100, owed: 900 }), null, NOW).value).toBe(0)
    expect(patchProgress(loan({ borrowed: 100, owed: 0 }), null, NOW).value).toBe(1)
    expect(patchProgress(loan({ owed: null, borrowed: null, started_at: NOW + MONTH, end_date: NOW + 2 * MONTH }), null, NOW).value).toBe(0)
  })
})

describe('holes', () => {
  test('one hole for each open loan, none for a closed or finished one', () => {
    const s = state({ loans: [loan({ id: 'a' }), loan({ id: 'b' }), loan({ id: 'c', closed_at: NOW - DAY }), loan({ id: 'd', end_date: NOW - 3 * DAY })] })
    expect(s.holes.map(h => h.id).sort()).toEqual(['a', 'b'])
    expect(s.builderMode).toBe('repairing')
  })

  test('size follows the EMI against the income, kept between 3 and 20', () => {
    const r = (emi, income) => state({ income, loans: [loan({ emi_amount: emi })] }).holes[0].radius
    expect(r(0, 100000)).toBe(3)
    expect(r(100, 100000)).toBeCloseTo(3 + 34 * Math.sqrt(0.001), 5)
    expect(r(25000, 100000)).toBeCloseTo(3 + 34 * 0.5, 5)
    expect(r(100000, 100000)).toBe(20)
    expect(r(500000, 100000)).toBe(20)
    expect(r(5000, 0)).toBe(20) // no income known: the biggest leak, not a crash
  })

  test('the jet follows the interest rate', () => {
    const p = (rate) => state({ loans: [loan({ interest_rate: rate })] }).holes[0].jetPressure
    expect(p(null)).toBe(0.5)
    expect(p(10)).toBe(0.5)
    expect(p(30)).toBe(1)
    expect(p(1)).toBe(0.15)
  })

  test('boards: 0 to 4 for an open loan, in steps of a fifth', () => {
    const stage = (p) => state({ loans: [loan({ borrowed: 100, owed: 100 - p })] }).holes[0].stage
    expect([0, 19, 20, 39, 40, 59, 60, 79, 80, 99, 100].map(stage)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4])
  })

  test('the biggest leak comes first and only three are shown, the rest are counted', () => {
    const loans = [1, 2, 3, 4, 5].map(i => loan({ id: 'x' + i, emi_amount: i * 4000 }))
    const s = state({ loans })
    expect(s.holes.map(h => h.id)).toEqual(['x5', 'x4', 'x3', 'x2', 'x1'])
    expect(MAX_SHOWN_HOLES).toBe(3)
    expect(s.hiddenHoles).toBe(2)
    expect(state({ loans: loans.slice(0, 2) }).hiddenHoles).toBe(0)
  })

  test('an estimated owed amount is flagged on the hole and on the total', () => {
    const exact = state({ loans: [loan()] })
    expect(exact.holes[0].estimated).toBe(false)
    expect(exact.loansEstimated).toBe(false)
    const guess = state({ loans: [loan({ owed: null })] })
    expect(guess.holes[0].estimated).toBe(true)
    expect(guess.loansEstimated).toBe(true)
    const unknown = state({ loans: [loan({ owed: null, end_date: null })] })
    expect(unknown.holes[0].owedUnknown).toBe(true)
    expect(unknown.loansOwed).toBe(0)
  })
})

describe('EMIs against income', () => {
  test('no loans: no holes, no leaks, an idle builder', () => {
    const s = state({ loans: [] })
    expect(s.holes).toEqual([])
    expect(s.emiTotal).toBe(0)
    expect(s.emiRatio).toBe(0)
    expect(s.leaksInCalm).toBe(false)
    expect(s.builderMode).toBe('idle')
  })

  test('EMIs that take all or more of the income leak even in a calm sea', () => {
    const calm = { budget: 30000, spent: 1000 }
    expect(state({ ...calm, income: 100000, loans: [loan({ emi_amount: 99999 })] }).leaksInCalm).toBe(false)
    expect(state({ ...calm, income: 100000, loans: [loan({ emi_amount: 100000 })] }).leaksInCalm).toBe(true)
    const over = state({ ...calm, income: 50000, loans: [loan({ id: 'a', emi_amount: 40000 }), loan({ id: 'b', emi_amount: 30000 })] })
    expect(over.emiRatio).toBeCloseTo(1.4, 5)
    expect(over.leaksInCalm).toBe(true)
    expect(over.seaState).toBe('calm')
  })

  test('EMIs with no known income count as the whole income', () => {
    const s = state({ income: 0, loans: [loan()] })
    expect(s.emiRatio).toBe(1)
    expect(s.leaksInCalm).toBe(true)
  })
})

describe('the sea', () => {
  const sea = (spent, day = 20, days = 30, budget = 10000) => seaFor({ budget, spent, dayOfPeriod: day, daysInPeriod: days })

  test('under 90% spent it follows the pace: calm, breezy, choppy', () => {
    expect(sea(4000).sea).toBe('calm') // 40% used, 67% of the days: pace 0.6
    expect(sea(5600).sea).toBe('calm') // pace 0.84
    expect(sea(5700).sea).toBe('breezy') // pace 0.855
    expect(sea(6900).sea).toBe('breezy') // pace 1.035
    expect(sea(7100).sea).toBe('choppy') // pace 1.065
  })

  test('90% or more is a storm warning, 100% or more a whirlpool', () => {
    expect(sea(8999, 29).sea).toBe('breezy')
    expect(sea(9000).sea).toBe('storm_warning')
    expect(sea(9999).sea).toBe('storm_warning')
    expect(sea(10000).sea).toBe('whirlpool')
    expect(sea(15000).sea).toBe('whirlpool')
  })

  test('the first and the last day of a 31-day period', () => {
    expect(sea(0, 1, 31, 31000).sea).toBe('calm')
    expect(sea(1000, 1, 31, 31000)).toMatchObject({ sea: 'breezy' }) // exactly on pace
    expect(sea(1000, 1, 31, 31000).pace).toBeCloseTo(1, 5)
    expect(sea(26000, 31, 31, 31000).sea).toBe('calm') // 84% used on the last day
    expect(sea(29000, 31, 31, 31000).sea).toBe('storm_warning')
    expect(sea(5000, 99, 31, 10000).pace).toBeCloseTo(0.5, 5) // a day past the end counts as the last day
    expect(sea(5000, 0, 30, 10000).pace).toBeCloseTo(15, 5) // day 0 counts as day 1
  })

  test('no budget to measure against is a calm sea that says so', () => {
    expect(seaFor({ budget: null, spent: 5000, dayOfPeriod: 5, daysInPeriod: 30 })).toMatchObject({ sea: 'calm', noBudget: true })
    expect(seaFor({ budget: undefined, spent: 0, dayOfPeriod: 5, daysInPeriod: 30 }).noBudget).toBe(true)
    expect(seaFor({ budget: 0, spent: 0, dayOfPeriod: 5, daysInPeriod: 30 })).toMatchObject({ sea: 'calm', noBudget: false })
    expect(seaFor({ budget: 0, spent: 10, dayOfPeriod: 5, daysInPeriod: 30 }).sea).toBe('whirlpool')
  })

  test('the chest holds what is left of the budget', () => {
    expect(state({ budget: 10000, spent: 2500 }).coins).toBe(0.75)
    expect(state({ budget: 10000, spent: 0 }).coins).toBe(1)
    expect(state({ budget: 10000, spent: 10000 }).coins).toBe(0)
    expect(state({ budget: 10000, spent: 12000 }).coins).toBe(0)
    expect(state({ budget: 10000, spent: -500 }).coins).toBe(1) // refunds cannot overfill it
    expect(state({ budget: null, spent: 100 }).coins).toBe(0)
  })
})

describe('gentle mode', () => {
  test('the sea is capped at choppy and the whirlpool and sinking never appear', () => {
    const storm = state({ gentle: true, budget: 10000, spent: 9500 })
    expect(storm.rawSea).toBe('storm_warning')
    expect(storm.seaState).toBe('choppy')
    const over = state({ gentle: true, budget: 10000, spent: 14000 })
    expect(over.rawSea).toBe('whirlpool')
    expect(over.seaState).toBe('choppy')
    expect(over.sinking).toBe(false)
  })

  test('calmer seas are left alone', () => {
    expect(state({ gentle: true, budget: 10000, spent: 1000 }).seaState).toBe('calm')
    expect(state({ gentle: true, budget: 10000, spent: 6500, dayOfPeriod: 20 }).seaState).toBe('breezy')
  })

  test('without it the whirlpool is real', () => {
    const over = state({ gentle: false, budget: 10000, spent: 14000 })
    expect(over.seaState).toBe('whirlpool')
    expect(over.sinking).toBe(true)
  })
})

describe('net worth', () => {
  test('savings and cash, plus what the user owns, less what is owed', () => {
    const s = state({ accountsNet: 142000, assetsTotal: 4780000, loans: [loan({ owed: 1800000 })] })
    expect(s.netWorth).toBe(142000 + 4780000 - 1800000)
    expect(s.tier).toBe(tierFor(3122000))
    expect(s.loansOwed).toBe(1800000)
  })

  test('someone with only a home loan is not shown as sunk: the home counts too', () => {
    const noHome = state({ accountsNet: 100000, loans: [loan({ owed: 2000000 })] })
    expect(noHome.netWorth).toBeLessThan(0)
    expect(noHome.tier).toBe(0)
    const withHome = state({ accountsNet: 100000, assetsTotal: 4500000, loans: [loan({ owed: 2000000 })] })
    expect(withHome.tier).toBeGreaterThanOrEqual(3)
  })

  test('a loan paid through a card is already in that card\'s dues, so it is not taken off twice', () => {
    const viaCard = state({ accountsNet: 500000, loans: [loan({ owed: 200000, card_id: 'c1', in_card_dues: null })] })
    expect(viaCard.loansOwed).toBe(0)
    expect(viaCard.netWorth).toBe(500000)
    expect(viaCard.holes).toHaveLength(1) // the leak is still drawn
    const notInDues = state({ accountsNet: 500000, loans: [loan({ owed: 200000, card_id: 'c1', in_card_dues: false })] })
    expect(notInDues.loansOwed).toBe(200000)
  })

  test('how far to the next boat', () => {
    const s = state({ accountsNet: THR(4) + (THR(5) - THR(4)) / 4 })
    expect(s.tier).toBe(4)
    expect(s.nextTierName).toBe('Fishing trawler')
    expect(s.progressToNext).toBeCloseTo(0.25, 5)
    expect(s.toNext).toBeCloseTo(THR(5) - (THR(4) + (THR(5) - THR(4)) / 4), 2)
    const top = state({ accountsNet: THR(10) * 2 })
    expect(top.tier).toBe(10)
    expect(top.nextTier).toBeNull()
    expect(top.toNext).toBe(0)
    expect(top.progressToNext).toBe(1)
    const raft = state({ accountsNet: THR(1) / 2 })
    expect(raft.tier).toBe(0)
    expect(raft.progressToNext).toBeCloseTo(0.5, 5)
  })
})

describe('events', () => {
  test('nothing is announced the first time', () => {
    expect(state({ accountsNet: THR(6), previousTier: null }).events).toEqual([])
  })

  test('a higher boat is a tierUp, a lower one a tierDown, the same is silent', () => {
    expect(state({ accountsNet: THR(5), previousTier: 4 }).events).toEqual([{ type: 'tierUp', from: 4, to: 5 }])
    expect(state({ accountsNet: THR(3), previousTier: 6 }).events).toEqual([{ type: 'tierDown', from: 6, to: 3 }])
    expect(state({ accountsNet: THR(5) + 1, previousTier: 5 }).events).toEqual([])
    expect(state({ accountsNet: THR(5) - 1, previousTier: 5 }).events).toEqual([]) // held by hysteresis
  })

  test('a loan that was open and no longer is, is a loanClosed', () => {
    const previous = { periodKey: 'p1', loanIds: ['a', 'b'], rawSea: 'calm' }
    const closed = state({ periodKey: 'p1', previous, loans: [loan({ id: 'a' }), loan({ id: 'b', lender: 'Second Lender', closed_at: NOW - 1000 })] })
    expect(closed.events).toEqual([{ type: 'loanClosed', loanId: 'b', lender: 'Second Lender' }])
    const deleted = state({ periodKey: 'p1', previous, loans: [loan({ id: 'a' })] })
    expect(deleted.events).toEqual([{ type: 'loanClosed', loanId: 'b', lender: '' }])
    expect(state({ periodKey: 'p1', previous, loans: [loan({ id: 'a' }), loan({ id: 'b' })] }).events).toEqual([])
  })

  test('a new period is a monthRollover, once', () => {
    const previous = { periodKey: '2026-11', loanIds: [], rawSea: 'calm' }
    expect(state({ periodKey: '2026-12', previous }).events).toEqual([{ type: 'monthRollover' }])
    expect(state({ periodKey: '2026-11', previous }).events).toEqual([])
    expect(state({ periodKey: null, previous }).events).toEqual([])
  })

  test('several events can come together, in a steady order', () => {
    const s = state({ accountsNet: THR(5), previousTier: 4, periodKey: 'b', previous: { periodKey: 'a', loanIds: ['gone'], rawSea: 'calm' } })
    expect(s.events.map(e => e.type)).toEqual(['tierUp', 'loanClosed', 'monthRollover'])
  })
})

describe('salvage after a whirlpool', () => {
  const start = NOW - 1 * DAY

  test('a month that ended in a whirlpool leaves three days of salvage', () => {
    const s = state({ periodKey: '2026-12', periodStart: start, previous: { periodKey: '2026-11', loanIds: [], rawSea: 'whirlpool' } })
    expect(s.salvage).toBe(true)
    expect(s.salvageUntil).toBe(start + 3 * DAY)
    expect(s.summary.salvageUntil).toBe(start + 3 * DAY)
  })

  test('it carries on through the three days from the saved summary, then stops', () => {
    const carried = state({ periodKey: '2026-12', periodStart: start, previous: { periodKey: '2026-12', loanIds: [], rawSea: 'calm', salvageUntil: start + 3 * DAY } })
    expect(carried.salvage).toBe(true)
    const later = deriveVoyageState({ income: 1, budget: 1, spent: 0, now: start + 3 * DAY + 1, periodKey: '2026-12', periodStart: start, previous: { periodKey: '2026-12', loanIds: [], rawSea: 'calm', salvageUntil: start + 3 * DAY } })
    expect(later.salvage).toBe(false)
    expect(later.salvageUntil).toBeNull()
  })

  test('a calm month leaves none, and neither does the same month', () => {
    expect(state({ periodKey: '2026-12', periodStart: start, previous: { periodKey: '2026-11', loanIds: [], rawSea: 'storm_warning' } }).salvage).toBe(false)
    expect(state({ periodKey: '2026-11', periodStart: start, previous: { periodKey: '2026-11', loanIds: [], rawSea: 'whirlpool' } }).salvage).toBe(false)
  })

  test('gentle mode still records the real sea, so salvage works the same', () => {
    const over = state({ gentle: true, budget: 100, spent: 500, periodKey: '2026-11' })
    expect(over.summary.rawSea).toBe('whirlpool')
    expect(over.seaState).toBe('choppy')
  })
})

describe('the function itself', () => {
  test('it does not change what it is given', () => {
    const loans = Object.freeze([Object.freeze(loan())])
    const previous = Object.freeze({ periodKey: 'a', loanIds: Object.freeze(['x']), rawSea: 'calm' })
    expect(() => state({ loans, previous, periodKey: 'b' })).not.toThrow()
  })

  test('the same input gives the same answer', () => {
    const input = { accountsNet: 3000000, loans: [loan()], previousTier: 4 }
    expect(state(input)).toEqual(state(input))
  })

  test('empty and odd input still gives a whole state', () => {
    const s = deriveVoyageState({ now: NOW })
    expect(s.tier).toBe(0)
    expect(s.holes).toEqual([])
    expect(s.seaState).toBe('calm')
    expect(s.noBudget).toBe(true)
    expect(s.summary).toEqual({ periodKey: null, loanIds: [], rawSea: 'calm', salvageUntil: null })
    expect(Number.isFinite(s.netWorth)).toBe(true)
  })

  test('the summary to save has the open loans and the real sea', () => {
    const s = state({ periodKey: 'k', budget: 100, spent: 95, loans: [loan({ id: 'a' }), loan({ id: 'b', closed_at: NOW - 1 })] })
    expect(s.summary).toEqual({ periodKey: 'k', loanIds: ['a'], rawSea: 'storm_warning', salvageUntil: null })
  })
})
