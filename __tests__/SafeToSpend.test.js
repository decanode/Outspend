/**
 * @jest-environment ./__tests__/londonTimezone.js
 */
/* global afterAll */
// Runs in a zone with daylight saving, so day counting is really exercised.

import { safeToSpend, previewSpend, potState, PACE_TOLERANCE, LATE_SALARY_HORIZON_DAYS } from '../src/services/SafeToSpend'
import { billsForPeriod, occurrencesBetween, isCardBill, OVERDUE_GRACE_DAYS } from '../src/services/BillMatch'
import { dayNumber, endDayNumber, firstCapturedDay, normName, isKnownMerchant } from '../src/services/DayMath'
import { salaryKey } from '../src/services/PayCycle'
import { setRegion } from '../src/regions'

const d = (y, m, day, h = 12) => new Date(y, m - 1, day, h).getTime()
let n = 0
const tx = (o) => ({ id: 't' + n++, type: 'DEBIT', amount: 100, merchant: 'Shop', category: 'Shopping', timestamp: d(2026, 11, 5), ...o })
const old = () => tx({ type: 'CREDIT', amount: 1, merchant: 'Old', timestamp: d(2025, 12, 1) })
const cap = (amount) => ({ id: 'b1', category: 'ALL', amount })
const sub = (o) => ({ id: 's' + n++, name: 'Netflix', merchant: 'Netflix', amount: 500, billing_cycle: 'MONTHLY', next_billing_date: d(2026, 11, 28, 0), is_active: true, ...o })
const NOW = d(2026, 11, 26) // 5 days left including today
const run = (o = {}) => safeToSpend({ txs: [old()], budgets: [cap(10000)], now: NOW, ...o })

beforeEach(() => setRegion('IN'))
afterAll(() => setRegion('IN'))

describe('N1 safe to spend', () => {
  test('left over the days left including today', () => {
    const r = run({ txs: [old(), tx({ amount: 6800 })] })
    expect(r).toMatchObject({ available: true, daysLeft: 5, totalDays: 30, left: 3200, safeToday: 640, spent: 6800, spendable: 10000 })
    expect(r.inputs).toMatchObject({ basis: 'budget', basisAmount: 10000, budgetId: 'b1', reservedBills: 0, goals: 0 })
    expect(r.lastDay).toBe(d(2026, 11, 30, 0))
  })

  test('never below zero, with the shortfall reported', () => {
    const r = run({ txs: [old(), tx({ amount: 12000 })] })
    expect(r).toMatchObject({ safeToday: 0, left: -2000, shortfall: 2000 })
    expect(r.pot).toMatchObject({ fill: 0, mood: 'over', overBecause: 'spending' })
  })

  test('rounds down, never up', () => {
    const r = run({ budgets: [cap(100)], now: d(2026, 11, 28) })
    expect(r.safeToday).toBe(33.33)
    setRegion('OTHER', 'JPY')
    expect(run({ budgets: [cap(100)], now: d(2026, 11, 28) }).safeToday).toBe(33)
  })

  test('goals reserve the monthly amount still required; finished and overdue goals do not', () => {
    const goal = (o) => ({ id: 'g' + n++, name: 'Trip', target_amount: 3000, saved_amount: 0, target_date: d(2027, 2, 20), ...o })
    const r = run({ goals: [goal(), goal({ saved_amount: 3000 }), goal({ target_date: d(2026, 1, 1) })] })
    expect(r.inputs.goals).toBe(1000)
    expect(r.inputs.goalItems).toHaveLength(1)
    expect(r).toMatchObject({ left: 9000, spendable: 9000 })
  })

  test('foreign currency, transfers and others shares are not spending', () => {
    const r = run({
      txs: [old(),
        tx({ amount: 900, currency: 'USD' }),
        tx({ amount: 5000, transfer: 'AUTO' }),
        tx({ amount: 1000, my_share: 250 }),
        tx({ id: 'orig', amount: 400 }), tx({ type: 'REFUND', amount: 100, linked_transaction_id: 'orig' })],
    })
    expect(r).toMatchObject({ spent: 550, left: 9450 })
  })

  describe('today', () => {
    const today = (o) => tx({ timestamp: d(2026, 11, 26, 9), ...o })
    const base = () => [old(), tx({ amount: 6800 })] // 3200 left, 640 a day
    const withToday = (...rows) => run({ txs: [...base(), ...rows] })

    test("today's number drops by the full amount spent today", () => {
      expect(withToday()).toMatchObject({ todayAllowance: 640, spentToday: 0, safeToday: 640, overToday: 0 })
      expect(withToday(today({ amount: 250 }))).toMatchObject({ todayAllowance: 640, spentToday: 250, safeToday: 390, overToday: 0, left: 2950 })
    })

    test('only today counts as spent today', () => {
      expect(withToday(today({ amount: 60 }), tx({ amount: 80, timestamp: d(2026, 11, 25, 23) })).spentToday).toBe(60)
    })

    test('overspending today shows 0 and tomorrow recalculates', () => {
      const rows = [today({ amount: 1000 })]
      const r = withToday(...rows)
      expect(r).toMatchObject({ todayAllowance: 640, safeToday: 0, overToday: 360, left: 2200 })
      expect(r.pot.mood).toBe('careful')
      expect(r.pot.fill).toBeGreaterThan(0)
      expect(run({ txs: [...base(), ...rows], now: d(2026, 11, 27) })).toMatchObject({ todayAllowance: 550, spentToday: 0, safeToday: 550, overToday: 0 })
    })

    test('using exactly the allowance is careful because of today only', () => {
      const r = run({ txs: [old(), today({ amount: 200 })], budgets: [cap(1000)] })
      expect(r).toMatchObject({ safeToday: 0, overToday: 0 })
      expect(r.pot).toMatchObject({ mood: 'careful', carefulBecause: 'today' })
    })

    test('a reserved bill paid today does not reduce today again', () => {
      const spend = today({ amount: 100 })
      const subscriptions = [sub()]
      const before = run({ subscriptions, txs: [...base(), spend] })
      const after = run({ subscriptions, txs: [...base(), spend, today({ merchant: 'Netflix', amount: 500 })] })
      expect(after).toMatchObject({ billsPaidToday: 500, spentToday: 100, spentTodayTotal: 600 })
      for (const k of ['todayAllowance', 'safeToday', 'overToday', 'left', 'pot']) expect(after[k]).toEqual(before[k])
    })

    test('a reserved bill paid today as a transfer does not reduce today either', () => {
      const before = run({ subscriptions: [sub()], txs: base() })
      const after = run({ subscriptions: [sub()], txs: [...base(), today({ merchant: 'Netflix', amount: 500, transfer: 'USER' })] })
      expect(after).toMatchObject({ spentToday: 0, todayAllowance: before.todayAllowance, safeToday: before.safeToday })
    })

    test('a bill that costs more than reserved spreads only the difference over the days left', () => {
      const r = run({ subscriptions: [sub()], txs: [...base(), today({ merchant: 'Netflix', amount: 600 })] })
      expect(r).toMatchObject({ spentToday: 0, todayAllowance: 520, safeToday: 520 })
    })

    test("a refund of something bought today gives today's amount back", () => {
      const r = withToday(today({ id: 'buy', amount: 250 }), today({ type: 'REFUND', amount: 250, linked_transaction_id: 'buy' }))
      expect(r).toMatchObject({ spentToday: 0, todayAllowance: 640, safeToday: 640 })
    })

    test('a larger refund of an older purchase is spread over the days left, not given to today', () => {
      const rows = [today({ type: 'REFUND', amount: 500 }), today({ amount: 100 })]
      const r = withToday(...rows)
      expect(r).toMatchObject({ spentToday: 0, left: 3600, todayAllowance: 720, safeToday: 720 })
      const { spentToday, todayAllowance, safeToday, left } = withToday(...rows, today({ amount: 300 }))
      expect(previewSpend(r, 300)).toMatchObject({ spentToday, todayAllowance, safeToday, left })
    })

    test('preview: 640 - 250 = 390', () => {
      expect(previewSpend(withToday(), 250)).toMatchObject({ todayAllowance: 640, spentToday: 250, safeToday: 390 })
      expect(previewSpend(withToday(), 700)).toMatchObject({ safeToday: 0, overToday: 60 })
    })
  })

  test.each([
    ['no budget, no salary', {}, 'no_budget_or_salary'],
    ['only category budgets are not a cap', { budgets: [{ id: 'x', category: 'Shopping', amount: 5000 }] }, 'only_category_budgets'],
    ['a zero cap is no cap', { budgets: [cap(0)] }, 'no_budget_or_salary'],
    ['salary confirmed but not seen', { budgets: [], salarySource: { key: salaryKey('Acme Ltd') } }, 'salary_not_seen'],
  ])('%s gives null and a reason', (_, o, reason) => {
    const r = run({ budgets: [], ...o })
    expect(r).toMatchObject({ available: false, reason, safeToday: null, left: null, pot: null, inputs: null, spent: 0 })
    expect(previewSpend(r, 10)).toBeNull()
  })

  test('an unconfirmed salary-looking credit is not a basis', () => {
    expect(run({ budgets: [], txs: [tx({ type: 'CREDIT', amount: 90000, merchant: 'Acme Salary' })] }).available).toBe(false)
  })

  describe('with a confirmed salary', () => {
    const source = { key: salaryKey('Acme Ltd') }
    const pay = (m, day, amount = 90000) => tx({ type: 'CREDIT', amount, merchant: 'ACME LTD', timestamp: d(2026, m, day) })

    test('uses the salary received in this pay cycle and the cycle as the period', () => {
      const r = run({ budgets: [], now: d(2026, 11, 25), salarySource: source, txs: [pay(9, 28), pay(10, 28, 80000), tx({ amount: 20000, timestamp: d(2026, 10, 29) })] })
      expect(r.period).toMatchObject({ mode: 'CYCLE', start: d(2026, 10, 28, 0), open: true })
      expect(r.inputs).toMatchObject({ basis: 'salary', basisAmount: 80000 })
      expect(r).toMatchObject({ left: 60000, daysLeft: 2, totalDays: 30, safeToday: 30000 })
      expect(r.flags).toMatchObject({ salaryLate: false, lateHorizonDays: null })
    })

    test('a late salary uses a rolling horizon instead of ending tomorrow', () => {
      for (const day of [19, 26, 30]) { // expected on 19 Nov
        const r = run({ budgets: [], salarySource: source, now: d(2026, 11, day), txs: [pay(9, 20), pay(10, 20, 70000)] })
        expect(r.flags).toMatchObject({ salaryLate: true, lateHorizonDays: LATE_SALARY_HORIZON_DAYS })
        expect(r).toMatchObject({ daysLeft: 7, safeToday: 10000, lastDay: d(2026, 11, day + 6, 0) })
        expect(r.period.end).toBe(d(2026, 11, day + 7, 0))
      }
    })

    test('the day before the expected salary is not late', () => {
      const r = run({ budgets: [], salarySource: source, now: d(2026, 11, 18), txs: [pay(9, 20), pay(10, 20)] })
      expect(r).toMatchObject({ daysLeft: 1, flags: { salaryLate: false } })
    })

    test('a late salary keeps aside unpaid bills due inside the horizon only', () => {
      const r = run({
        budgets: [], salarySource: source, txs: [pay(9, 20), pay(10, 20, 70000)],
        subscriptions: [sub({ next_billing_date: d(2026, 12, 2, 0) }), sub({ name: 'Gym', merchant: 'Gym', next_billing_date: d(2026, 12, 3, 0) })],
      })
      expect(r.inputs.reservedBills).toBe(500)
      expect(r.bills.map(b => b.name)).toEqual(['Netflix'])
      expect(r.safeToday).toBe(9928.57)
    })

    test('an overall budget wins over salary', () => {
      expect(run({ salarySource: source, txs: [pay(10, 28)] }).inputs.basis).toBe('budget')
    })
  })

  test('capture that began mid-period is flagged', () => {
    expect(run({ txs: [tx({ timestamp: d(2026, 11, 10) })] }).flags).toMatchObject({ partialPeriod: true, trackingSince: d(2026, 11, 10, 0) })
    expect(run({ txs: [tx({ timestamp: d(2026, 11, 1, 23) })] }).flags.partialPeriod).toBe(false)
    expect(run({ txs: [] }).flags).toMatchObject({ partialPeriod: true, trackingSince: null })
  })

  test('preview matches a real extra spend', () => {
    const preview = previewSpend(run({ txs: [old(), tx({ amount: 6800 })] }), 700)
    const real = run({ txs: [old(), tx({ amount: 6800 }), tx({ amount: 700, timestamp: NOW })] })
    const { todayAllowance, spentToday, overToday, safeToday, left, shortfall, pot } = real
    expect(preview).toEqual({ todayAllowance, spentToday, overToday, safeToday, left, shortfall, pot })
  })
})

describe('day counting', () => {
  test('this file really runs with daylight saving', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset() - new Date(2026, 6, 1).getTimezoneOffset()).toBe(60)
  })

  test('spring forward and fall back do not change day counts', () => {
    // clocks change on 29 Mar and 25 Oct 2026 in London
    expect(dayNumber(d(2026, 3, 30, 0)) - dayNumber(d(2026, 3, 29, 0))).toBe(1)
    expect(dayNumber(d(2026, 10, 26, 0)) - dayNumber(d(2026, 10, 25, 0))).toBe(1)
    expect(run({ now: d(2026, 3, 28, 23) })).toMatchObject({ daysLeft: 4, totalDays: 31 })
    expect(run({ now: d(2026, 10, 25, 0) })).toMatchObject({ daysLeft: 7, totalDays: 31 })
    expect(run({ now: d(2026, 10, 31, 23) }).daysLeft).toBe(1)
  })

  test('a period end an hour off midnight counts as that midnight', () => {
    const midnight = d(2026, 11, 27, 0)
    expect(endDayNumber(midnight - 3600000)).toBe(dayNumber(midnight))
    expect(endDayNumber(midnight + 3600000)).toBe(dayNumber(midnight))
  })

  test('an open pay cycle across a clock change keeps whole days', () => {
    const r = run({
      budgets: [cap(3000)], now: d(2026, 10, 20), salarySource: { key: 'acmeltd' },
      txs: [tx({ type: 'CREDIT', merchant: 'Acme Ltd', amount: 90000, timestamp: d(2026, 10, 1) })],
    })
    expect(r).toMatchObject({ daysLeft: 11, totalDays: 30 })
  })

  test('first captured day ignores deleted and future rows', () => {
    expect(firstCapturedDay([tx({ timestamp: d(2026, 1, 1), is_deleted: true }), tx({ timestamp: d(2027, 1, 1) }), tx()], NOW)).toBe(d(2026, 11, 5, 0))
  })

  test('names in any script stay distinct', () => {
    expect(normName('Chai-Point  (HSR)')).toBe('chaipointhsr')
    expect(isKnownMerchant('சரவணா')).toBe(true)
    expect(isKnownMerchant('Unknown Vendor')).toBe(false)
  })
})

describe('bills: never subtracted twice', () => {
  const november = { mode: 'MONTH', start: d(2026, 11, 1, 0), end: d(2026, 12, 1, 0) }
  const bills = (subs, txs, now = NOW) => billsForPeriod(subs, txs, november, now)
  const paid = (o) => tx({ merchant: 'Netflix', amount: 500, ...o })

  test('an unpaid bill later in the period is reserved', () => {
    const r = run({ subscriptions: [sub()] })
    expect(r).toMatchObject({ left: 9500, spendable: 9500 })
    expect(r.bills[0]).toMatchObject({ status: 'upcoming', counted: 500 })
  })

  test('paying a reserved bill changes neither left nor the pot', () => {
    const before = run({ subscriptions: [sub()] })
    // the app may or may not have moved the billing date on
    for (const next of [d(2026, 11, 28, 0), d(2026, 12, 28, 0)]) {
      const after = run({ subscriptions: [sub({ next_billing_date: next })], txs: [old(), paid({ timestamp: d(2026, 11, 26, 8) })] })
      expect(after.inputs).toMatchObject({ reservedBills: 0, paidBills: 500, spent: 500 })
      expect(after).toMatchObject({ left: before.left, spendable: before.spendable, safeToday: before.safeToday, pot: before.pot })
      expect(after.bills[0].status).toBe('paid')
    }
  })

  test('paid early in the previous period: nothing reserved or counted', () => {
    const r = bills([sub({ next_billing_date: d(2026, 11, 1, 0) })], [paid({ timestamp: d(2026, 10, 29) })], d(2026, 11, 1))
    expect(r).toMatchObject({ reserved: 0, paidInSpend: 0 })
    expect(r.bills[0]).toMatchObject({ status: 'paid', counted: 0 })
  })

  test('next period bill paid early is a bill payment, not everyday spending', () => {
    const r = bills([sub({ next_billing_date: d(2026, 12, 2, 0) })], [paid({ timestamp: d(2026, 11, 25) })])
    expect(r).toMatchObject({ reserved: 0, paidInSpend: 500 })
  })

  test('a split bill counts only your share once paid', () => {
    const r = run({ subscriptions: [sub()], txs: [old(), paid({ timestamp: NOW, my_share: 250 })] })
    expect(r.inputs).toMatchObject({ reservedBills: 0, paidBills: 250, spent: 250 })
    expect(r.left).toBe(9750)
  })

  test('a bill paid as a transfer is taken off exactly once', () => {
    const before = run({ subscriptions: [sub()] })
    const r = run({ subscriptions: [sub()], txs: [old(), paid({ timestamp: NOW, transfer: 'USER' })] })
    expect(r.bills[0].status).toBe('paid_transfer')
    expect(r.inputs).toMatchObject({ spent: 0, reservedBills: 0, paidByTransfer: 500, paidBills: 500 })
    expect(r).toMatchObject({ left: before.left, spendable: before.spendable })
  })

  test('card bills are ignored because card purchases are already spending', () => {
    for (const name of ['HDFC Credit Card', 'SBI card bill', 'CC payment']) expect(isCardBill({ name })).toBe(true)
    expect(isCardBill({ name: 'Netflix' })).toBe(false)
    const r = run({ subscriptions: [sub({ name: 'ICICI credit card', merchant: 'ICICI credit card' })] })
    expect(r.inputs.reservedBills).toBe(0)
    expect(r.ignoredBills[0].reason).toBe('card_bill')
  })

  test('paused and zero-amount subscriptions are not reserved', () => {
    expect(bills([sub({ is_active: false }), sub({ amount: 0 })], []).reserved).toBe(0)
  })

  test('one payment settles one bill; two plans at one merchant pair by amount', () => {
    const small = sub({ id: 'small', name: 'Cloud', merchant: 'Google Play', amount: 130 })
    const big = sub({ id: 'big', name: 'Music', merchant: 'Google Play', amount: 189 })
    const r = bills([small, big], [tx({ merchant: 'Google Play', amount: 189, timestamp: NOW })])
    expect(r.bills.find(b => b.subscriptionId === 'big').status).toBe('paid')
    expect(r.bills.find(b => b.subscriptionId === 'small').status).toBe('upcoming')
    expect(r.reserved).toBe(130)
  })

  test.each([
    ['raised price, same name', { amount: 649 }, 'paid'],
    ['bank spelling, same price', { merchant: 'NETFLIX.COM MUMBAI' }, 'paid'],
    ['similar name, different price', { merchant: 'Netflix Gift Store', amount: 900 }, 'upcoming'],
    ['same name, very different amount', { amount: 2000 }, 'upcoming'],
    ['other merchant, same price', { merchant: 'Cafe' }, 'upcoming'],
    ['too long before the due date', { timestamp: d(2026, 11, 10) }, 'upcoming'],
    ['foreign currency', { currency: 'USD' }, 'upcoming'],
    ['deleted', { is_deleted: true }, 'upcoming'],
    ['a refund', { type: 'REFUND' }, 'upcoming'],
    ['a cash withdrawal', { transfer: 'AUTO', to_account_id: 'cash' }, 'upcoming'],
  ])('%s -> %s', (_, o, status) => {
    expect(bills([sub()], [paid({ timestamp: NOW, ...o })]).bills[0].status).toBe(status)
  })

  test('a merchant renamed through a refund link or the bill name still matches', () => {
    expect(bills([sub({ merchant: 'NFLX', name: 'Netflix' })], [paid({ timestamp: NOW })]).bills[0].status).toBe('paid')
  })

  test('recently due and unseen stays reserved for the grace days only', () => {
    const s = sub({ next_billing_date: d(2026, 11, 24, 0) })
    expect(bills([s], [], d(2026, 11, 24 + OVERDUE_GRACE_DAYS))).toMatchObject({ reserved: 500 })
    expect(bills([s], [], d(2026, 11, 24 + OVERDUE_GRACE_DAYS)).bills[0].status).toBe('overdue')
    expect(bills([s], [], d(2026, 11, 25 + OVERDUE_GRACE_DAYS)).reserved).toBe(0)
  })

  test('after the date is rolled forward, unseen is overdue only for bills that are really captured', () => {
    const rolled = sub({ next_billing_date: d(2026, 12, 25, 0) })
    expect(bills([rolled], []).reserved).toBe(0)
    const r = bills([rolled], [paid({ timestamp: d(2026, 10, 25) })])
    expect(r.reserved).toBe(500)
    expect(r.bills[0].status).toBe('overdue')
  })

  test('a bill due on the last day of the previous period is still kept aside', () => {
    const r = bills([sub({ next_billing_date: d(2026, 10, 31, 0) })], [], d(2026, 11, 1))
    expect(r.bills.map(b => b.status)).toEqual(['overdue', 'upcoming'])
  })

  test('a bill due on the first day of the next period is not reserved', () => {
    expect(bills([sub({ next_billing_date: d(2026, 12, 1, 0) })], []).reserved).toBe(0)
  })

  test('yearly bills count only in their month', () => {
    expect(bills([sub({ billing_cycle: 'YEARLY', next_billing_date: d(2027, 6, 1, 0) })], []).reserved).toBe(0)
    expect(bills([sub({ billing_cycle: 'YEARLY', next_billing_date: d(2026, 11, 29, 0) })], []).reserved).toBe(500)
  })

  test('month ends are clamped without drifting', () => {
    const dates = occurrencesBetween(sub({ next_billing_date: d(2026, 1, 31, 0) }), dayNumber(d(2025, 11, 1)), dayNumber(d(2026, 4, 1))).map(o => o.due)
    expect(dates).toEqual([d(2025, 11, 30, 0), d(2025, 12, 31, 0), d(2026, 1, 31, 0), d(2026, 2, 28, 0), d(2026, 3, 31, 0)])
  })
})

describe('N2 pot', () => {
  const pot = (left, spendable, daysLeft = 15, totalDays = 30, safeToday = 10) => potState({ left, spendable, daysLeft, totalDays, safeToday })

  test('says why it is careful', () => {
    expect(pot(900, 1000, 15, 30, 0)).toMatchObject({ mood: 'careful', carefulBecause: 'today' })
    expect(pot(100, 1000, 15, 30, 0).carefulBecause).toBe('pace')
    expect(pot(0, 1000, 15, 30, 0).carefulBecause).toBe('empty')
    expect(pot(-5, 1000, 15, 30, 0).carefulBecause).toBeNull()
  })

  test('compares money left with days left', () => {
    expect(pot(500, 1000)).toMatchObject({ fill: 0.5, timeShare: 0.5, mood: 'on_track' })
    expect(pot((0.5 - PACE_TOLERANCE) * 1000, 1000).mood).toBe('on_track')
    expect(pot(390, 1000).mood).toBe('careful')
    expect(pot(-1, 1000)).toMatchObject({ fill: 0, mood: 'over', overBecause: 'spending' })
  })

  test('an empty pot is never on track, even on the last day', () => {
    expect(pot(0, 1000, 1, 30, 0)).toMatchObject({ fill: 0, mood: 'careful' })
  })

  test('bills and goals larger than the basis are told apart from overspending', () => {
    const r = run({ budgets: [cap(400)], subscriptions: [sub()] })
    expect(r).toMatchObject({ safeToday: 0, left: -100, spendable: -100 })
    expect(r.pot).toMatchObject({ fill: 0, mood: 'over', overBecause: 'commitments' })
  })

  test('refunds above spending never overfill', () => {
    expect(pot(1200, 1000).fill).toBe(1)
  })

  test('fill, number and mood always agree', () => {
    for (let spent = 0; spent <= 1200; spent += 25) {
      for (const day of [1, 15, 30]) {
        const r = run({ budgets: [cap(1000)], now: d(2026, 11, day), txs: [old(), tx({ amount: spent, timestamp: d(2026, 11, 1) })] })
        expect(r.pot.fill > 0).toBe(r.left > 0)
        expect(r.safeToday).toBeLessThanOrEqual(Math.max(r.left, 0))
        expect(r.pot.mood === 'over').toBe(r.left < 0)
        if (r.safeToday === 0) expect(r.pot.mood).not.toBe('on_track')
      }
    }
  })
})
