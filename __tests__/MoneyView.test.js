import {
  signedMoney, preview, moneySummary, budgetView, goalView, ordinal, planInsights, suggestionsFrom, owedView, dueAmount, cardStatus,
} from '../src/services/MoneyView'
import { formatMoney, setRegion } from '../src/regions'

const DAY = 86400000
const NOW = new Date(2026, 10, 20, 12).getTime()

beforeEach(() => setRegion('IN'))

const account = (over) => ({ id: 'a1', name: 'Bank', type: 'SAVINGS', balance: 1000, last_reconciled_at: NOW - 10 * DAY, last4: '1111', created_at: 1, ...over })
const tx = (over) => ({ id: 't1', type: 'DEBIT', amount: 100, merchant: 'Shop', timestamp: NOW - DAY, ...over })

test('signedMoney keeps the minus sign', () => {
  expect(signedMoney(-50)).toBe(`−${formatMoney(50)}`)
  expect(signedMoney(50)).toBe(formatMoney(50))
})

test('preview shows three rows until expanded', () => {
  expect(preview([1, 2, 3, 4], false)).toEqual({ shown: [1, 2, 3], more: true })
  expect(preview([1, 2, 3, 4], true).shown).toHaveLength(4)
  expect(preview([1, 2], false).more).toBe(false)
})

test('summary subtracts card dues, orders cash after banks and ignores other currencies', () => {
  const accounts = [account({ id: 'cash', type: 'CASH', balance: 200, last4: null }), account()]
  const cards = [{ id: 'c1', name: 'Card', limit: 1000, billing_day: 1 }]
  const txs = [
    tx({ id: 'x', card_id: 'c1', amount: 300 }),
    tx({ id: 'y', account_id: 'a1', amount: 999, currency: 'USD' }),
  ]
  const s = moneySummary({ accounts, cards, txs, checks: [{ accountId: 'a1', status: 'match' }], now: NOW })
  expect(s.total).toBe(900)
  expect(s.hasForeign).toBe(true)
  expect(s.accountRows.map(r => r.id)).toEqual(['a1', 'cash'])
  expect(s.accountRows[0].status).toEqual({ tone: 'good', text: 'Matches your last bank SMS' })
  expect(s.accountRows[1].isPocket).toBe(true)
  expect(s.cardRows[0].status.text).toBe('Estimate from your messages')
})

test('summary states a balance gap and a negative cash pocket', () => {
  const accounts = [account(), account({ id: 'cash', type: 'CASH', balance: -5, last4: null })]
  const s = moneySummary({ accounts, cards: [], txs: [], checks: [{ accountId: 'a1', status: 'gap', gap: -20 }], now: NOW })
  expect(s.accountRows[0].status.text).toBe(`Bank SMS is ${formatMoney(20)} lower than the app`)
  expect(s.accountRows[1].status.tone).toBe('alert')
})

test('card due amount and limit wording', () => {
  expect(dueAmount(10)).toEqual({ text: `−${formatMoney(10)}`, tone: 'alert' })
  expect(dueAmount(-10)).toEqual({ text: `+${formatMoney(10)}`, tone: 'good' })
  expect(dueAmount(0).tone).toBe('ink')
  expect(cardStatus({ estimated: true, outstanding: 1, level: 'critical' }).text).toBe('Limit almost reached. Due is an estimate')
  expect(cardStatus({ estimated: false, outstanding: -1, level: 'ok' }).text).toBe('Paid ahead')
})

test('budgets put the overall cap first with what is left', () => {
  const view = budgetView({
    budgets: [{ id: 'f', category: 'Food & Dining', amount: 50 }, { id: 'all', category: 'ALL', amount: 1000 }],
    txs: [tx({ category: 'Food & Dining' })],
    salarySource: null,
    now: NOW,
  })
  expect(view.title).toBe('Budgets this month')
  expect(view.rows.map(r => r.title)).toEqual(['Monthly cap', 'Food & Dining'])
  expect(view.rows[0].left).toBe(`${formatMoney(900)} left`)
  expect(view.rows[0].allowance).toContain('a day')
  expect(view.rows[1].left).toBe(`${formatMoney(50)} over`)
  expect(view.rows[1].detail).toContain('Over budget')
})

test('goal messages cover done, overdue and in progress', () => {
  const goal = { name: 'Trip', target_amount: 100, saved_amount: 60, target_date: NOW + 60 * DAY }
  expect(goalView(goal, 0, NOW).title).toBe('Trip is 60% there')
  expect(goalView(goal, 1000, NOW).message).toContain('on track')
  expect(goalView({ ...goal, saved_amount: 100 }, 0, NOW).message).toBe('Goal reached')
  expect(goalView({ ...goal, target_date: NOW - DAY }, 0, NOW).message).toContain('Target date passed')
})

test('ordinal handles the teens', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'])
})

test('payday and subscription suggestions ignore other-currency payments', () => {
  const credits = [1, 2].map(i => tx({ id: `s${i}`, type: 'CREDIT', amount: 90000, merchant: 'Salary Co', currency: 'USD', timestamp: NOW - i * 30 * DAY }))
  expect(planInsights({ txs: credits, subs: [], now: NOW }).payday).toBeNull()
  const charges = [1, 2, 3].map(i => tx({ id: `n${i}`, amount: 10, merchant: 'Stream', currency: 'USD', timestamp: NOW - i * 30 * DAY }))
  expect(suggestionsFrom(charges, { now: NOW })).toEqual([])
  expect(suggestionsFrom(charges.map(t => ({ ...t, currency: null })), { now: NOW })).toHaveLength(1)
})

test('owed amounts are listed per currency and never added together', () => {
  const split = (over) => ({ person: 'Asha', amount: 100, is_settled: false, transaction_id: 'home', ...over })
  const view = owedView(
    [split(), split({ person: 'asha', amount: 5, transaction_id: 'usd' }), split({ person: 'Ben', is_settled: true })],
    [{ id: 'usd', currency: 'USD' }],
  )
  expect(view.homeTotal).toBe(100)
  expect(view.people).toHaveLength(1)
  expect(view.people[0].amounts).toEqual([{ currency: null, owed: 100 }, { currency: 'USD', owed: 5 }])
  expect(view.people[0].amountText).toBe(`${formatMoney(100)} and ${formatMoney(5, 'USD')}`)
  expect(view.people[0].countText).toBe('2 payments')
})
