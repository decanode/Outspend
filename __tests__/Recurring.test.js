import { detectSubscriptions, isDismissed, subscriptionKey } from '../src/services/SubscriptionDetector'
import { groupOf, everyMonthView, recurringCard, candidateFromPayment, paymentPlan, trackedMatch } from '../src/services/RecurringView'
import { billsForPeriod } from '../src/services/BillMatch'
import { backupSettings } from '../src/services/Backup'

jest.mock('../src/db', () => ({ database: {} }))
jest.mock('../src/data/categories', () => ({ loadCategories: jest.fn() }))

const d = (m, day, y = 2026) => new Date(y, m, day, 12).getTime()
let n = 0
const tx = (o) => ({ id: `t${++n}`, type: 'DEBIT', amount: 500, merchant: 'Example Gym', timestamp: d(8, 5), ...o })
const monthly = (o, months = [7, 8, 9]) => months.map(m => tx({ ...o, timestamp: d(m, 5) }))
const now = d(9, 20)
const detect = (txs, options = {}) => detectSubscriptions(txs, { now, ...options })
const sub = (o) => ({ id: 's1', name: 'Example Gym', merchant: 'Example Gym', amount: 500, billing_cycle: 'MONTHLY', next_billing_date: d(10, 5), is_active: true, ...o })

describe('recurring payments that used to be missed', () => {
  test('a month that was not captured', () => {
    expect(detect(monthly({}, [6, 7, 9]))).toHaveLength(1)
  })
  test('two bills from one payee among one-off payments', () => {
    const txs = [...monthly({ amount: 5100 }), ...monthly({ amount: 7200 }), tx({ amount: 99, timestamp: d(8, 20) }), tx({ amount: 20000, timestamp: d(8, 25) })]
    const out = detect(txs)
    expect(out.map(s => s.amount)).toEqual([7200, 5100])
    expect(new Set(out.map(s => s.key)).size).toBe(2)
  })
  test('a reference number that changes every month, and later bills still match', () => {
    const txs = [7, 8, 9].map(m => tx({ merchant: `ACME FINSERV-10000${m}`, timestamp: d(m, 5) }))
    const [found] = detect(txs)
    expect(found.merchant).toBe('ACME FINSERV')
    const tracked = sub({ name: found.merchant, merchant: found.merchant, next_billing_date: found.nextDate })
    const next = tx({ merchant: 'ACME FINSERV-999999', timestamp: d(10, 5) })
    const out = billsForPeriod([tracked], [...txs, next], { start: d(10, 1), end: d(11, 1) }, d(10, 6))
    expect(out).toMatchObject({ reserved: 0, paidInSpend: 500 })
  })
  test('a second item from a tracked payee, only when the tracked one has its own payments', () => {
    const txs = [...monthly({ amount: 500 }), ...monthly({ amount: 900 })]
    expect(detect(txs, { existing: [sub()] }).map(s => s.amount)).toEqual([900])
    // The tracked bill simply costs more now: not offered again, or it would be counted twice.
    expect(detect(monthly({ amount: 700 }), { existing: [sub()] })).toHaveLength(0)
  })
  test('a renamed or hand-typed tracked item is not offered again', () => {
    const txs = monthly({})
    expect(detect(txs, { existing: [sub({ name: 'Fitness', merchant: 'Fitness', detected_from_tx_id: txs[2].id })] })).toHaveLength(0)
    expect(detect(txs, { existing: [sub({ name: 'Example Gym family', merchant: 'Example Gym family' })] })).toHaveLength(0)
  })
})

describe('EMIs', () => {
  test('one payment with clear wording, in the payee or the message', () => {
    const [a] = detect([tx({ merchant: 'ACH D- ACME FIN-EMI', timestamp: d(9, 5) })])
    expect(a).toMatchObject({ group: 'EMI', firstPayment: true, cycle: 'MONTHLY', nextDate: d(10, 5) })
    const [b] = detect([tx({ merchant: 'Acme Finance', raw_text: 'Debited 500.00 towards your loan EMI', timestamp: d(9, 5) })])
    expect(b).toMatchObject({ group: 'EMI', firstPayment: true })
  })
  test.each([
    ['an automatic-debit code alone', { merchant: 'NACH ACME LTD' }],
    ['ACH alone', { merchant: 'ACH D- ACME LTD' }],
    ['a stored loan kind without wording', { merchant: 'Acme Finance', kind: 'LOAN' }],
    ['an offer to convert', { merchant: 'Acme Store', raw_text: 'Spent 500. Eligible for EMI of Rs 50 a month' }],
    ['a person', { merchant: 'Mr Emi Example' }],
    ['no name', { merchant: 'Unknown Vendor', raw_text: 'Debited towards your loan EMI' }],
    ['an old one', { merchant: 'Acme Loan EMI', timestamp: d(5, 5) }],
  ])('one payment is not enough: %s', (_, o) => {
    expect(detect([tx({ timestamp: d(9, 5), ...o })])).toHaveLength(0)
  })
  test.each([
    ['SIP wording', { merchant: 'ACH D- ACME AMC-SIP' }],
    ['a mutual fund', { merchant: 'Acme Mutual Fund' }],
    ['an investment kind', { kind: 'INVEST' }],
    ['a transfer', { transfer: 'USER' }],
    ['a cash withdrawal', { to_account_id: 'cash', transfer: 'AUTO' }],
    ['a card bill', { merchant: 'Acme Credit Card Bill' }],
    ['passing through', { pass_amount: 100 }],
  ])('never offered even when repeating: %s', (_, o) => {
    expect(detect(monthly(o))).toHaveLength(0)
    expect(paymentPlan(tx(o), [])).toBeNull()
  })
  test('chance repeats among other payments are not offered', () => {
    const noise = [3, 11, 19, 27].map(day => tx({ amount: 100 + day * 37, timestamp: d(8, day) }))
    expect(detect([...noise, ...monthly({ amount: 250 }, [8, 9])])).toHaveLength(0)
  })
})

describe('dismissals', () => {
  test('old keys still hold, including one saved with a reference number', () => {
    expect(detect(monthly({}), { dismissed: [subscriptionKey('Example Gym', 'MONTHLY')] })).toHaveLength(0)
    const txs = monthly({ merchant: 'ACME FINSERV-100009' })
    const key = subscriptionKey('ACME FINSERV-100009', 'MONTHLY')
    expect(detect(txs, { dismissed: [key] })).toHaveLength(0)
    expect(isDismissed(detect(txs)[0], [key])).toBe(true)
  })
})

describe('marking and groups', () => {
  test('a marked payment, and one without a name', () => {
    expect(candidateFromPayment(tx({ timestamp: d(9, 5) }), 'MONTHLY', now)).toMatchObject({ group: 'SUB', nextDate: d(10, 5) })
    expect(candidateFromPayment(tx({ merchant: 'Unknown Vendor' }))).toEqual({ problem: 'unnamed' })
  })
  test('what is already tracked is found, so it is not created twice', () => {
    const item = candidateFromPayment(tx({}), 'MONTHLY', now)
    expect(trackedMatch(item, [sub()])).toBeTruthy()
    expect(trackedMatch({ ...item, amount: 900 }, [sub()])).toBeNull()
    expect(paymentPlan(tx({ amount: 900 }), [sub()]).others).toHaveLength(1)
  })
  test('the user choice wins over the name and the first payment', () => {
    expect(groupOf(sub({ name: 'Car loan' }))).toBe('EMI')
    expect(groupOf(sub(), {}, { kind: 'LOAN' })).toBe('EMI')
    expect(groupOf(sub({ name: 'Car loan' }), { s1: 'SUB' })).toBe('SUB')
    expect(groupOf(sub(), null)).toBe('SUB')
  })
  test('the chosen groups travel in a backup; an old backup sets none', () => {
    expect(backupSettings({ settings: { planGroups: { s1: 'EMI' } } })).toEqual({ planGroups: { s1: 'EMI' } })
    expect(backupSettings({ settings: { dismissedSubscriptions: [] } })).not.toHaveProperty('planGroups')
  })
})

describe('Every month and the Today card', () => {
  test('monthly cost per group: yearly per month, paused and card bills left out', () => {
    const view = everyMonthView({
      now,
      subs: [
        sub(), sub({ id: 's2', name: 'Cloud plan', amount: 1200, billing_cycle: 'YEARLY' }),
        sub({ id: 's3', name: 'Bike loan', amount: 3000, next_billing_date: d(9, 25) }),
        sub({ id: 's4', name: 'Paused thing', is_active: false }), sub({ id: 's5', name: 'Credit card bill', amount: 9000 }),
      ],
      suggestions: [{ key: 'k', group: 'EMI' }],
    })
    expect(view.sections.map(s => s.monthly)).toEqual([3000, 600])
    expect(view.total).toBe(3600)
    expect(view.next).toContain('Bike loan')
    expect(view.newCount).toBe(1)
    expect(view.sections[1].yearlyNote).toBeTruthy()
    expect(everyMonthView({ subs: [], now }).empty).toBe(true)
  })
  test('card only for new items or an unpaid bill due within 3 days', () => {
    const subs = [sub({ next_billing_date: d(9, 23) })]
    expect(recurringCard({ subs, txs: [], now }).title).toContain('in 3 days')
    expect(recurringCard({ subs, txs: [], now: d(9, 19) })).toBeNull()
    expect(recurringCard({ subs, txs: [tx({ timestamp: d(9, 19) })], now })).toBeNull()
    expect(recurringCard({ subs: [], txs: [], newCount: 2, now }).title).toContain('2 new')
  })
})
