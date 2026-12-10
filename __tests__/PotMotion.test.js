// N18: what the pot animates. All data here is made up.
import { planPot, levelBefore, coinCount, MIN_COINS, MAX_COINS, SALARY_COINS, BULK_OLD_ROWS } from '../src/services/PotMotion'
import { safeToSpend } from '../src/services/SafeToSpend'
import { potShare } from '../src/services/TodayText'
import { coinPath, coinTiming } from '../src/components/kit/potGeometry'
import { salaryKey } from '../src/services/PayCycle'
import { setRegion } from '../src/regions'

const d = (m, day, h = 12) => new Date(2026, m - 1, day, h).getTime()
const NOW = d(11, 20)
const LATER = d(11, 21)
let n = 0
const tx = (o) => {
  const timestamp = o.timestamp ?? d(11, 5)
  return { id: 'p' + n++, type: 'DEBIT', amount: 100, merchant: 'Shop', category: 'Shopping', timestamp, created_at: timestamp, ...o }
}
/** A row that arrives after the first look. */
const added = (o = {}) => tx({ timestamp: d(11, 21, 9), created_at: d(11, 21, 9), ...o })
const base = [tx({ type: 'CREDIT', amount: 1, merchant: 'Old', timestamp: d(1, 1) }), tx({ amount: 2000 })]
const cap = [{ id: 'b', category: 'ALL', amount: 10000 }]

const look = (txs, seen, now, o = {}) => {
  const o2 = { budgets: cap, subscriptions: [], salarySource: null, ...o }
  const result = safeToSpend({ txs, now, ...o2 })
  return { result, ...planPot({ txs, result, seen, salarySource: o2.salarySource, now }) }
}
/** First look at `base`, then another look with `rows` added. */
const after = (rows, o, now = LATER) => look([...base, ...rows], look(base, null, NOW, o).snapshot, now, o)
const kinds = (p) => p.phases.map(x => x.kind)

beforeEach(() => setRegion('IN'))

test('the very first view animates nothing and shows the true level', () => {
  const p = look(base, null, NOW)
  expect(p.phases).toEqual([])
  expect(p.from).toBe(0.8)
  expect(p.to).toBe(0.8)
  expect(levelBefore(null, p.result)).toBeNull()
  expect(levelBefore({ junk: true }, p.result)).toBeNull()
  expect(levelBefore({ ...p.snapshot, fill: 0.9 }, p.result)).toBe(0.9)
})

test('new spending is one combined coins-out ending on the true level', () => {
  const p = after([added({ amount: 700 }), added({ amount: 300, kind: 'LOAN' })])
  expect(p.phases).toHaveLength(1)
  expect(p.phases[0]).toMatchObject({ kind: 'out', amount: 1000, from: 0.8, to: 0.7 })
  expect(p.phases[0].label).toContain('spent')
  expect(p.to).toBe(p.result.pot.fill)
})

test('money in plays first; income that does not raise the budget leaves the level alone', () => {
  const p = after([added({ amount: 500 }), added({ type: 'CREDIT', amount: 4000, merchant: 'Friend' })])
  expect(kinds(p)).toEqual(['in', 'out'])
  expect(p.phases[0]).toMatchObject({ coins: MIN_COINS, from: 0.8, to: 0.8, amount: 4000 })
  expect(p.phases[1]).toMatchObject({ from: 0.8, to: 0.75 })
})

test('a refund raises the level', () => {
  const p = after([added({ type: 'REFUND', amount: 500 })])
  expect(p.phases[0]).toMatchObject({ kind: 'in', amount: 500, from: 0.8, to: 0.85 })
  expect(p.phases[0].label).toContain('refund')
})

test('a refund and spending together go up and then down', () => {
  const p = after([added({ type: 'REFUND', amount: 500 }), added({ amount: 1000 })])
  expect(p.phases[0].to).toBeCloseTo(0.85)
  expect(p.phases[1].to).toBeCloseTo(0.75)
})

test('never replays: the same payments on a second look are quiet, and so are several opens', () => {
  const rows = [...base, added({ amount: 500 })]
  const first = look(rows, look(base, null, NOW).snapshot, LATER)
  const second = look(rows, first.snapshot, LATER + 5000)
  const third = look(rows, second.snapshot, LATER + 3600000)
  expect(first.phases).toHaveLength(1)
  expect(second.phases).toEqual([])
  expect(third.phases).toEqual([])
})

test('a row saved just before a look is not replayed, even after delete and undo', () => {
  const row = added({ amount: 500, created_at: LATER - 1000 })
  const a = look([...base, row], null, LATER)
  const b = look(base, a.snapshot, LATER + 5000)
  expect(look([...base, row], b.snapshot, LATER + 9000).phases).toEqual([])
})

test('a row saved at the moment of a look that missed it still plays next time', () => {
  const seen = look(base, null, LATER).snapshot
  expect(look([...base, added({ created_at: LATER - 500 })], seen, LATER + 2000).phases).toHaveLength(1)
})

test('editing or deleting an old payment only moves the level', () => {
  const seen = look(base, null, NOW).snapshot
  const edited = look([base[0], { ...base[1], amount: 5000 }], seen, LATER)
  expect(edited).toMatchObject({ phases: [], from: 0.8, to: 0.5 })
  expect(look([base[0]], seen, LATER)).toMatchObject({ phases: [], from: 0.8, to: 1 })
})

test('a message a day late plays, an old back-dated one does not', () => {
  expect(after([added({ timestamp: d(11, 19) })]).phases).toHaveLength(1)
  expect(after([added({ timestamp: d(11, 6) })]).phases).toEqual([])
})

test('importing history never celebrates it, including its newest messages', () => {
  const old = Array.from({ length: BULK_OLD_ROWS }, (_, i) => added({ timestamp: d(11, 2 + i) }))
  const p = after([...old, added({ type: 'CREDIT', amount: 90000 }), added()])
  expect(p.phases).toEqual([])
  expect(p.to).toBe(p.result.pot.fill)
})

test('many payments since a long gap are still real changes', () => {
  const rows = Array.from({ length: 30 }, () => added())
  expect(after(rows).phases[0]).toMatchObject({ kind: 'out', amount: 3000 })
})

test('excluded kinds make no coins', () => {
  const p = after([
    added({ kind: 'CASH' }), added({ transfer: 'AUTO' }), added({ kind: 'TRANSFER' }), added({ kind: 'INVEST' }),
    added({ type: 'CREDIT', transfer: 'USER' }), added({ type: 'CREDIT', kind: 'INVEST' }),
    added({ type: 'CREDIT', card_id: 'c1' }), added({ pass_amount: 100 }),
    added({ source: 'PASS_HAND', type: 'CREDIT', kind: 'PASS' }),
  ])
  expect(p.phases).toEqual([])
})

test('netted interest and the part of a payment that is yours do count', () => {
  expect(after([added({ source: 'PASS', amount: 40 })]).phases[0]).toMatchObject({ kind: 'out', amount: 40 })
  expect(after([added({ amount: 900, pass_amount: 600 })]).phases[0].amount).toBe(300)
  expect(after([added({ amount: 900, my_share: 450 })]).phases[0].amount).toBe(450)
})

test('hidden duplicates and foreign money make no coins', () => {
  const p = after([added({ is_deleted: true, dup_state: 'MERGED' }), added({ currency: 'USD' }), added({ type: 'CREDIT', currency: 'USD' })])
  expect(p.phases).toEqual([])
})

describe('salary and new periods', () => {
  const source = { key: salaryKey('Acme Payroll'), merchant: 'Acme Payroll' }
  const pay = (day, month, o = {}) => tx({ type: 'CREDIT', amount: 50000, merchant: 'Acme Payroll', category: null, timestamp: d(month, day), ...o })
  const o = { budgets: [], salarySource: source }
  const october = [base[0], pay(1, 10), tx({ amount: 49000, timestamp: d(10, 10) })]

  test('salary starting a cycle fills the pot from what was left, with the most coins', () => {
    const seen = look(october, null, d(10, 30), o).snapshot
    const p = look([...october, pay(31, 10)], seen, d(10, 31, 18), o)
    expect(p.phases).toHaveLength(1)
    expect(p.phases[0]).toMatchObject({ kind: 'in', salary: true, coins: SALARY_COINS, label: 'Salary arrived', from: 0.02, to: 1 })
  })

  test('with a budget, salary is celebrated but the level stays', () => {
    const p = after([added({ type: 'CREDIT', amount: 50000, merchant: 'Acme Payroll' })], { salarySource: source })
    expect(p.phases[0]).toMatchObject({ coins: SALARY_COINS, from: 0.8, to: 0.8 })
  })

  test('a new month with a budget starts full, and last month spends make no coins', () => {
    const seen = look(base, null, d(11, 29)).snapshot
    const lastNight = tx({ amount: 900, timestamp: d(11, 30, 22) })
    const quiet = look([...base, lastNight], seen, d(12, 1))
    expect(quiet.phases).toEqual([])
    expect(quiet.to).toBe(1)
    const spent = look([...base, lastNight, tx({ amount: 1000, timestamp: d(12, 1, 9) })], seen, d(12, 1))
    expect(spent.phases).toHaveLength(1)
    expect(spent.phases[0]).toMatchObject({ kind: 'out', amount: 1000, from: 1, to: 0.9 })
  })
})

test('a reserved bill being paid shows coins but does not move the pot', () => {
  const subs = [{ id: 's', name: 'Gym', merchant: 'Gym', amount: 500, billing_cycle: 'MONTHLY', next_billing_date: d(11, 21, 0), is_active: true }]
  const p = after([added({ amount: 500, merchant: 'Gym' })], { subscriptions: subs })
  expect(p.phases[0]).toMatchObject({ kind: 'out', amount: 500 })
  expect(p.phases[0].to).toBeCloseTo(p.phases[0].from)
})

test('no budget or salary: no pot, no animation, and the next pot is a first view', () => {
  const p = after([added()], { budgets: [] })
  expect(p).toMatchObject({ snapshot: null, phases: [] })
})

test('more coins for larger amounts, with a cap', () => {
  expect(coinCount(1, 10000)).toBe(MIN_COINS)
  expect(coinCount(2500, 10000)).toBeGreaterThan(coinCount(100, 10000))
  expect(coinCount(999999, 10000)).toBe(MAX_COINS)
  expect(coinCount(5, 0)).toBe(MAX_COINS)
})

test('each movement of coins lasts about two seconds', () => {
  for (const count of [1, MIN_COINS, MAX_COINS, SALARY_COINS]) {
    const { duration, gap } = coinTiming(count)
    expect(duration + gap * (count - 1)).toBeLessThanOrEqual(1900)
  }
  for (const kind of ['in', 'out']) {
    const path = coinPath(kind, 3)
    for (const list of [path.x, path.y, path.opacity, path.turn]) expect(list).toHaveLength(path.at.length)
    expect(path.opacity[0]).toBe(0)
  }
})

test('the share in words rounds down', () => {
  const share = (fill) => potShare({ pot: { fill } })
  expect(share(1)).toBe('100% of your spending money is left')
  expect(share(0.999)).toBe('99% of your spending money is left')
  expect(share(0.29)).toBe('29% of your spending money is left')
  expect(share(0.001)).toBe('Less than 1% of your spending money is left')
  expect(share(0)).toBe('0% of your spending money is left')
})
