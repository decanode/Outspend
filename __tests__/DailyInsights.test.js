/**
 * @jest-environment ./__tests__/londonTimezone.js
 */
/* global afterAll */
// N3 no-spend days, N4 leak finder, N5 story data.

import { noSpendStats } from '../src/services/NoSpend'
import { findLeaks, priceRises, repeatMerchants, SMALL_MIN_COUNT } from '../src/services/Leaks'
import { buildStory, comparePeriod } from '../src/services/Story'
import { makePeriod } from '../src/services/Insights'
import { makeCyclePeriod } from '../src/services/PayCycle'
import { setRegion, scaled } from '../src/regions'

const d = (y, m, day, h = 12) => new Date(y, m - 1, day, h).getTime()
let n = 0
const tx = (o) => ({ id: 'x' + n++, type: 'DEBIT', amount: 100, merchant: 'Shop', category: 'Shopping', timestamp: d(2026, 11, 5), ...o })
const NOV = makePeriod('MONTH', d(2026, 11, 15))
const NOW = d(2026, 11, 26)

beforeEach(() => setRegion('IN'))
afterAll(() => setRegion('IN'))

describe('N3 no-spend days', () => {
  const stats = (txs, o = {}) => noSpendStats(txs, { now: d(2026, 11, 10), ...o })
  const on = (day, o = {}) => tx({ timestamp: d(2026, 11, day), ...o })

  test('counts finished days from the first captured day only', () => {
    const r = stats([on(3), on(6)])
    expect(r).toMatchObject({ trackingSince: d(2026, 11, 3, 0), countedDays: 7, noSpendDays: 5, bestStreak: 3, currentStreak: 3, todayClear: true })
    expect(r.days).toEqual([4, 5, 7, 8, 9].map(day => d(2026, 11, day, 0)))
  })

  test('no data gives nothing', () => {
    expect(stats([])).toMatchObject({ trackingSince: null, countedDays: 0, noSpendDays: 0, currentStreak: 0, todayClear: null })
  })

  test('installed today: nothing to count yet', () => {
    expect(stats([tx({ type: 'CREDIT', timestamp: d(2026, 11, 10, 9) })])).toMatchObject({ countedDays: 0, currentStreak: 0, todayClear: true })
  })

  test('spending today ends the streak; today is never counted', () => {
    expect(stats([on(3), on(10, { timestamp: d(2026, 11, 10, 9) })])).toMatchObject({ currentStreak: 0, todayClear: false, noSpendDays: 6 })
  })

  test('income, transfers, foreign money and zero shares are not spending', () => {
    const r = stats([
      on(3, { type: 'CREDIT' }), on(4, { transfer: 'AUTO' }), on(5, { currency: 'USD' }), on(6, { my_share: 0 }),
      on(7, { type: 'REFUND' }), on(8, { is_deleted: true }),
    ])
    expect(r.noSpendDays).toBe(7)
  })

  test('a same-day refund does not undo a spending day', () => {
    expect(stats([on(8), on(8, { type: 'REFUND' })]).days).toEqual([d(2026, 11, 9, 0)])
  })

  test('a range limits the counts but not the current streak', () => {
    const r = stats([tx({ timestamp: d(2026, 10, 20) }), on(2)], { start: NOV.start, end: NOV.end })
    expect(r).toMatchObject({ from: NOV.start, countedDays: 9, noSpendDays: 8, currentStreak: 7 })
  })

  test('daylight saving adds or removes no days', () => {
    const r = noSpendStats([tx({ timestamp: d(2026, 3, 27, 23) })], { now: d(2026, 4, 2, 0) })
    expect(r).toMatchObject({ countedDays: 6, noSpendDays: 5, currentStreak: 5 })
    const back = noSpendStats([tx({ timestamp: d(2026, 10, 23, 0) })], { now: d(2026, 10, 28, 23) })
    expect(back).toMatchObject({ countedDays: 5, noSpendDays: 4 })
  })
})

describe('N4 leaks', () => {
  const charges = (amounts, o = {}, first = 7) =>
    amounts.map((amount, i) => tx({ merchant: 'Netflix', amount, timestamp: d(2026, first + i, 12), ...o }))
  const rises = (txs, subs) => priceRises(txs, NOV, subs)
  const tracked = [{ name: 'Netflix', merchant: 'Netflix', is_active: true }]

  test('small purchases use the scaled threshold and need a minimum count', () => {
    const small = (count) => Array.from({ length: count }, (_, i) => tx({ amount: scaled(200) - 1, merchant: 'M' + i }))
    expect(findLeaks(small(SMALL_MIN_COUNT - 1), NOV, { now: NOW }).smallBuys).toBeNull()
    const r = findLeaks([...small(SMALL_MIN_COUNT), tx({ amount: scaled(200) })], NOV, { now: NOW })
    expect(r.smallBuys).toMatchObject({ count: SMALL_MIN_COUNT, total: (scaled(200) - 1) * SMALL_MIN_COUNT, threshold: scaled(200) })
    expect(r.headline.type).toBe('small_buys')
    setRegion('US')
    expect(findLeaks(small(5), NOV, { now: NOW }).smallBuys.threshold).toBe(scaled(200))
  })

  test('repeated merchants need four payments and a meaningful total', () => {
    const many = (merchant, count, amount, o) => Array.from({ length: count }, () => tx({ merchant, amount, ...o }))
    const r = repeatMerchants([
      ...many('Swiggy', 5, 300), ...many('Tiny', 6, 10), ...many('Thrice', 3, 900), ...many('Unknown Vendor', 8, 500),
      ...many('Own', 5, 900, { transfer: 'USER' }),
    ], NOV)
    expect(r).toEqual([{ merchant: 'Swiggy', count: 5, total: 1500 }])
  })

  test('a steady monthly charge that goes up is a price rise', () => {
    const r = rises(charges([499, 499, 499, 499, 649]))
    expect(r).toEqual([expect.objectContaining({ merchant: 'Netflix', from: 499, to: 649, increase: 150, pct: 30, cycle: 'MONTHLY' })])
    expect(findLeaks(charges([499, 499, 499, 499, 649]), NOV, { now: NOW }).headline.type).toBe('price_rise')
  })

  test('a tracked subscription needs less history', () => {
    const txs = charges([499, 499, 649], {}, 9)
    expect(rises(txs)).toEqual([])
    expect(rises(txs, tracked)).toHaveLength(1)
    expect(rises(charges([499, 649], {}, 10), tracked)).toEqual([])
  })

  test('only reported in the period of the first new charge', () => {
    expect(rises(charges([499, 499, 499, 649, 649]))).toEqual([])
    expect(rises(charges([499, 499, 499, 649]))).toEqual([]) // the rise was in October
  })

  test('split bills compare the full price, not your share', () => {
    const txs = charges([600, 600, 600, 600, 600])
    txs[4].my_share = 300
    txs[0].my_share = 100
    expect(rises(txs)).toEqual([])
  })

  test.each([
    ['varying amounts (utility)', charges([800, 950, 870, 910, 1200])],
    ['a tiny change', charges([499, 499, 499, 499, 509])],
    ['more than double', charges([499, 499, 499, 499, 1499])],
    ['a drop', charges([649, 649, 649, 649, 499])],
    ['foreign currency (exchange rate)', charges([10, 10, 10, 10, 12], { currency: 'USD' })],
    ['transfers', charges([5000, 5000, 5000, 5000, 6000], { transfer: 'USER' })],
    ['an unknown payee', charges([499, 499, 499, 499, 649], { merchant: 'Unknown Vendor' })],
    ['a shop visited in between', [...charges([100, 100, 100, 100, 150]), tx({ merchant: 'Netflix', amount: 100, timestamp: d(2026, 10, 20) })]],
    ['weekly visits', [1, 8, 15, 22].map((day, i) => tx({ merchant: 'Gym', amount: i === 3 ? 300 : 200, timestamp: d(2026, 11, day) }))],
  ])('no false alarm for %s', (_, txs) => expect(rises(txs)).toEqual([]))

  test('empty period', () => {
    expect(findLeaks([], NOV, { now: NOW })).toEqual({ smallBuys: null, repeats: [], priceRises: [], headline: null })
  })
})

describe('N5 story', () => {
  const before = tx({ timestamp: d(2026, 9, 1), amount: 1 })
  const data = () => [
    before,
    tx({ amount: 1000, timestamp: d(2026, 10, 10) }),
    tx({ amount: 9000, timestamp: d(2026, 10, 29) }), // after the same-day cut
    tx({ amount: 12000, category: 'Housing', merchant: 'Landlord', timestamp: d(2026, 11, 1) }),
    tx({ amount: 400, category: 'Food & Dining', merchant: 'Swiggy', timestamp: d(2026, 11, 2) }),
    tx({ amount: 600, category: 'Food & Dining', merchant: 'Swiggy', timestamp: d(2026, 11, 3) }),
    tx({ amount: 300, merchant: 'Store', timestamp: d(2026, 11, 4) }),
    tx({ type: 'CREDIT', amount: 50000, merchant: 'Employer', timestamp: d(2026, 11, 1) }),
  ]
  const types = (s) => s.cards.map(c => c.type)

  test('five cards from real data', () => {
    const s = buildStory(data(), NOV, { now: NOW })
    expect(types(s)).toEqual(['total', 'category', 'merchant', 'no_spend', 'savings'])
    expect(s).toMatchObject({ inProgress: true, partialPeriod: false })
    expect(s.cards[0]).toMatchObject({ total: 13300, previousTotal: 1000, delta: 12300, comparison: 'same_days' })
    expect(s.cards[1]).toMatchObject({ name: 'Food & Dining', amount: 1000, after: 'Housing', sharePct: 8 })
    expect(s.cards[2]).toMatchObject({ name: 'Swiggy', amount: 1000, count: 2 })
    expect(s.cards[3]).toMatchObject({ noSpendDays: 21, countedDays: 25, bestStreak: 21 })
    expect(s.cards[4]).toMatchObject({ income: 50000, spent: 13300, saved: 36700, savedPct: 73 })
  })

  test('a finished period compares whole periods', () => {
    const c = comparePeriod(data(), NOV, d(2026, 12, 5))
    expect(c).toMatchObject({ inProgress: false, previousTotal: 10000, comparison: 'full_period', deltaPct: 33 })
  })

  test('no spending gives no cards', () => {
    expect(buildStory([before], NOV, { now: NOW }).cards).toEqual([])
  })

  test('installed mid-period: no comparison and no savings claim', () => {
    const s = buildStory(data().filter(t => t.timestamp >= d(2026, 11, 2, 0)).concat(tx({ type: 'CREDIT', amount: 50000, timestamp: d(2026, 11, 3) })), NOV, { now: NOW })
    expect(s.partialPeriod).toBe(true)
    expect(types(s)).not.toContain('savings')
    expect(s.cards[0]).toMatchObject({ previousTotal: null, deltaPct: null, comparison: null, reason: 'partial_history' })
  })

  test('nothing spent before gives no percentage', () => {
    expect(comparePeriod([before, tx()], NOV, NOW)).toMatchObject({ previousTotal: null, reason: 'no_previous_spend' })
  })

  test('cards without data are skipped, and overspending is not a savings card', () => {
    const s = buildStory([before, tx({ category: null, merchant: 'Unknown Vendor' }), tx({ type: 'CREDIT', amount: 10 })], NOV, { now: NOW })
    expect(types(s)).toEqual(['total', 'no_spend'])
  })

  test('without a no-spend day, shows the lightest day', () => {
    const txs = [before, ...[1, 2, 3, 4].map(day => tx({ amount: day === 3 ? 20 : 200, timestamp: d(2026, 11, day) }))]
    const card = buildStory(txs, NOV, { now: d(2026, 11, 5) }).cards.find(c => c.type === 'best_day')
    expect(card).toMatchObject({ date: d(2026, 11, 3, 0), amount: 20, countedDays: 4 })
  })

  test('works for a pay cycle', () => {
    const now = d(2026, 11, 10)
    const cycle = makeCyclePeriod([d(2026, 9, 28), d(2026, 10, 28)], now, now)
    const txs = [before, tx({ amount: 500, timestamp: d(2026, 9, 30) }), tx({ amount: 700, timestamp: d(2026, 10, 30) })]
    expect(buildStory(txs, cycle, { now }).cards[0]).toMatchObject({ total: 700, previousTotal: 500, comparison: 'same_days' })
  })
})
