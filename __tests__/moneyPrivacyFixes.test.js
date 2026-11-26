// T12: remaining money and privacy fixes. Each has the fixed case and the case that must not change.
import { looksLikeTransfer } from '../src/services/TransferDetector'
import { analyzeSms } from '../src/services/RegexEngine'
import { planIngest } from '../src/services/IngestPlanner'
import { addCycle, rollForward, intendedDay, detectSubscriptions, pickedBillingDate } from '../src/services/SubscriptionDetector'
import { occurrencesBetween } from '../src/services/BillMatch'
import { detectSalary, upcomingBills } from '../src/services/Planning'
import { averageSurplus } from '../src/services/Insights'
import { fieldAmount, skippedInitial, skippedFields } from '../src/services/EntryInput'
import { parseAmount, parseSignedAmount, toDateInput } from '../src/utils/format'
import { dayNumber } from '../src/services/DayMath'
import { applyRegionSettings, getRegion, homeCurrency } from '../src/regions'
import { loadSkipped, logSkipped, clearSkipped } from '../src/services/SkippedLog'
import { clearWidget } from '../src/services/WidgetSync'
import { updateWidget } from '../src/native/Widget'
import AsyncStorage from '@react-native-async-storage/async-storage'

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map()
  return {
    __esModule: true,
    default: {
      getItem: async (k) => (store.has(k) ? store.get(k) : null),
      setItem: async (k, v) => { store.set(k, v) },
      removeItem: async (k) => { store.delete(k) },
    },
  }
})
jest.mock('../src/native/Widget', () => ({ updateWidget: jest.fn(async () => {}) }))
jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))

const d = (y, m, day, h = 12) => new Date(y, m, day, h).getTime()
const ymd = (ts) => toDateInput(ts)
const IN = { region: 'IN', currency: 'INR', numberStyle: null }

beforeEach(() => applyRegionSettings(IN))

describe('I-T8-1: saved numbers in form fields', () => {
  test('with a decimal comma, an unchanged field reads back as the same number', () => {
    getRegion().decimal = ',' // no shipped region has a decimal comma yet; beforeEach restores it
    expect(fieldAmount(12.5)).toBe('12,50')
    expect(parseAmount(fieldAmount(12.5))).toBe(12.5)
    expect(parseAmount(fieldAmount(1234.05))).toBe(1234.05)
    expect(parseSignedAmount(fieldAmount(-12.5))).toBe(-12.5)
  })

  test('whole, zero, missing and decimal-point values are unchanged', () => {
    expect(fieldAmount(500)).toBe('500')
    expect(fieldAmount(0)).toBe('0')
    expect(fieldAmount(undefined)).toBe('')
    expect(parseAmount(fieldAmount(12.5))).toBe(12.5)
  })

  test('a currency without minor units does not round a stored fraction away', () => {
    applyRegionSettings({ region: 'OTHER', currency: 'JPY', numberStyle: null })
    expect(parseAmount(fieldAmount(12.5))).toBe(12.5)
  })
})

describe('I-T9-1: delete all data', () => {
  const entry = { id: 'sms_1', sender: 'VM-HDFCBK', timestamp: 1, body: 'Txn of Rs.800 failed', reason: 'failed', amount: 800 }

  test('the skipped-message text is removed, and other storage is left alone', async () => {
    await AsyncStorage.setItem('other', 'kept')
    await logSkipped([entry])
    expect((await loadSkipped()).entries).toHaveLength(1)
    await clearSkipped()
    expect(await loadSkipped()).toEqual({ entries: [], dismissed: [] })
    expect(await AsyncStorage.getItem('outspend:skipped:v1')).not.toContain('Txn of')
    expect(await AsyncStorage.getItem('other')).toBe('kept')
  })

  test('the widget goes back to what a new install shows, with no figures', async () => {
    await clearWidget()
    expect(updateWidget).toHaveBeenCalledWith('Open Outspend', '')
  })
})

describe('I-T3-2: card purchases are spending, card bills are transfers', () => {
  test.each([
    'Debit Card payment of Rs.599 at NETFLIX from A/c XX1234',
    'Your Debit Card payment of Rs.1,200 is successful',
    'Your card payment of Rs.250 at TESCO was successful',
    'Credit Card payment of Rs.599 at NETFLIX successful',
    'Spent Rs 500 on Card XX1 at SHOP. Credit card bill payment is easy in our app',
    'Rs.500 debited from A/c XX1234 to SWIGGY. Pay your credit card bill on our app',
    'Rs.500 debited from A/c XX1234 to SWIGGY. To check card dues, SMS DUE to 5676712',
    'Rs.900 paid to AMAZON using HDFC Credit Card XX12. Card outstanding: Rs.4,000',
  ])('purchase: %s', (text) => expect(looksLikeTransfer(text)).toBe(false))

  test.each([
    'Payment of Rs.5,000 towards your HDFC credit card bill',
    'CC payment to ICICI card',
    'Rs.5,000 debited from A/c XX1234 towards your credit card bill payment on 5-10-26',
    'Rs. 5000 debited for HDFC Card bill',
    'Rs.5,000 debited from A/c XX1234 for CC payment. Pay your bills on time',
    'Rs.5,000 debited from A/c XX1234 towards your HDFC card payment',
    'Credit Card payment of Rs.5,000 received on your card XX99',
    'Rs.5,000 debited. Info: CREDIT CARD DUES',
  ])('card bill: %s', (text) => expect(looksLikeTransfer(text)).toBe(true))

  test('only new rows are judged: the plan never patches the transfer flag of a stored row', () => {
    const existing = [{ id: 'old', type: 'DEBIT', amount: 599, timestamp: d(2026, 9, 1), source: 'SMS', merchant: 'Netflix', transfer: 'AUTO', external_id: 'x' }]
    const plan = planIngest([{ sender: 'VM-HDFCBK', body: 'Debit Card payment of Rs.599 debited at NETFLIX', timestamp: d(2026, 10, 1) }], { existing })
    expect(plan.creates).toHaveLength(1)
    expect(plan.creates[0].transfer).toBeNull()
    expect(plan.updates).toEqual([])
  })
})

describe('I-T3-3: a failed payment counts only when the money clearly came back', () => {
  const read = (body) => analyzeSms('VM-HDFCBK', body, d(2026, 9, 5))

  test.each([
    'UPI txn of Rs.500 to Swiggy failed. Rs.500 has been reversed to your A/c XX1234',
    'Your payment of Rs.500 failed and the amount was refunded',
    'Rs.500 debited for a failed txn has been credited back to A/c XX1234',
    'Txn of Rs.500 declined. Amount reversed to your card XX8899',
  ])('returned: %s', (body) => expect(read(body).tx).toMatchObject({ type: 'REFUND', amount: 500 }))

  test.each([
    'Txn of Rs.800 at AMAZON failed',
    'Txn of Rs.800 at AMAZON failed due to insufficient funds',
    'Txn of Rs.800 failed. If debited, it will be reversed to your A/c within 3 days',
    'Txn of Rs.800 failed. Any amount debited will be refunded',
    'Txn of Rs.800 failed. Amount, if debited, is reversed to your account in 5 days',
    'Txn of Rs.800 failed. Reversal has been initiated',
    'Txn of Rs.800 failed. Refund request is being processed',
    'Txn of Rs.800 failed. Amount has not been reversed yet',
    'Txn of Rs.800 failed. Has it been reversed to your account? Call us',
    'Txn of Rs.800 failed. Rs.200 has been refunded to your A/c',
    'Refund failed: Rs.800 could not be processed',
    'Txn of Rs.800 failed. To get it refunded to your account, contact the bank',
  ])('adds nothing and stays skipped: %s', (body) => expect(read(body)).toMatchObject({ reject: 'failed' }))

  test('a one-time code or advert is still refused', () => {
    expect(read('OTP 1234. Rs.500 has been reversed after a failed txn').reject).toBe('otp')
    expect(read('Offer: failed txn of Rs.500 has been refunded, click here').reject).toBe('promo')
  })

  test('a failed ATM withdrawal that is reversed is not negative spending', () => {
    const plan = planIngest([{ sender: 'VM-HDFCBK', body: 'ATM txn of Rs.2000 failed. Rs.2000 has been reversed to A/c XX1234', timestamp: d(2026, 9, 5) }], {})
    expect(plan.creates[0]).toMatchObject({ type: 'REFUND', transfer: 'AUTO' })
  })
})

describe('I-T4-1: month-end bills keep their day', () => {
  const run = (start, cycle, times) => {
    const out = []
    let t = start
    for (let i = 0; i < times; i++) { t = addCycle(t, cycle); out.push(ymd(t)) }
    return out
  }

  test('a bill on the 31st uses shorter months\' last day and returns to the 31st', () => {
    expect(run(d(2027, 0, 31), 'MONTHLY', 5)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30'])
    expect(run(d(2027, 11, 30), 'MONTHLY', 3)).toEqual(['2028-01-30', '2028-02-29', '2028-03-30'])
  })

  test('a yearly bill on 29 February returns in the next leap year', () => {
    expect(run(d(2028, 1, 29), 'YEARLY', 4)).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'])
  })

  test('the day survives being saved after each roll', () => {
    const stored = rollForward(d(2027, 0, 31), 'MONTHLY', d(2027, 1, 1))
    expect(ymd(stored)).toBe('2027-02-28')
    expect(ymd(rollForward(JSON.parse(JSON.stringify(stored)), 'MONTHLY', d(2027, 2, 1)))).toBe('2027-03-31')
  })

  test('ordinary days, and a bill that is really on the 28th, do not move', () => {
    expect(run(d(2027, 0, 5), 'MONTHLY', 2)).toEqual(['2027-02-05', '2027-03-05'])
    expect(run(d(2027, 1, 28), 'MONTHLY', 2)).toEqual(['2027-03-28', '2027-04-28'])
    expect(addCycle(d(2027, 0, 5), 'MONTHLY')).toBe(d(2027, 1, 5))
  })

  test('a stray timestamp that looks marked is ignored unless it is a month end', () => {
    expect(intendedDay(new Date(2027, 1, 10, 12, 0, 59, 931).getTime())).toBe(10)
  })

  test('Coming up and bill matching follow the intended day', () => {
    const stored = addCycle(d(2027, 0, 31), 'MONTHLY')
    const sub = { id: 's', name: 'Rent', amount: 100, billing_cycle: 'MONTHLY', next_billing_date: stored, is_active: true }
    expect(upcomingBills([sub], d(2027, 1, 20), 60).items.map(i => ymd(i.date))).toEqual(['2027-02-28', '2027-03-31'])
    const days = occurrencesBetween(sub, dayNumber(d(2027, 0, 1)), dayNumber(d(2027, 3, 30))).map(o => ymd(o.due))
    expect(days).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  })

  test('detection takes the real day from an earlier month-end charge', () => {
    const charge = (ts) => ({ id: String(ts), type: 'DEBIT', merchant: 'Gym', amount: 900, timestamp: ts })
    const [found] = detectSubscriptions([charge(d(2027, 0, 31)), charge(d(2027, 1, 28))], { now: d(2027, 2, 1) })
    expect(ymd(found.nextDate)).toBe('2027-03-31')
    const [plain] = detectSubscriptions([charge(d(2027, 0, 28)), charge(d(2027, 1, 28))], { now: d(2027, 2, 1) })
    expect(ymd(plain.nextDate)).toBe('2027-03-28')
  })

  test('the edit form keeps the stored moment unless the date is changed', () => {
    const stored = addCycle(d(2027, 0, 31), 'MONTHLY')
    const sub = { next_billing_date: stored }
    expect(pickedBillingDate('2027-02-28', sub, d(2027, 1, 1))).toBe(stored)
    const moved = pickedBillingDate('2027-02-27', sub, d(2027, 1, 1))
    expect(ymd(addCycle(moved, 'MONTHLY'))).toBe('2027-03-27')
    expect(pickedBillingDate('nope', null, d(2027, 1, 1))).toBeNull()
  })
})

describe('I-T7-2: other currencies are filtered where the figures are worked out', () => {
  const now = d(2026, 9, 20)
  const pay = (m, o = {}) => ({ id: `p${m}${o.currency || ''}`, type: 'CREDIT', merchant: 'Acme Payroll', amount: 90000, timestamp: d(2026, m, 1), ...o })
  const charge = (m, o = {}) => ({ id: `c${m}`, type: 'DEBIT', merchant: 'Cloud', amount: 10, timestamp: d(2026, m, 5), ...o })

  test('foreign rows give no salary, surplus or subscription', () => {
    const foreign = { currency: 'USD' }
    expect(detectSalary([pay(8, foreign), pay(9, foreign)], now)).toBeNull()
    expect(averageSurplus([pay(7, foreign), pay(8, foreign)], now)).toBe(0)
    expect(detectSubscriptions([charge(8, foreign), charge(9, foreign)], { now })).toEqual([])
  })

  test('home rows, tagged or not, still count', () => {
    const home = { currency: homeCurrency() }
    expect(detectSalary([pay(8), pay(9, home)], now)).toMatchObject({ amount: 90000 })
    expect(averageSurplus([pay(7), pay(8, home)], now)).toBeGreaterThan(0)
    expect(detectSubscriptions([charge(8), charge(9, home)], { now })).toHaveLength(1)
  })
})

describe('I-T8-2: a skipped message keeps its currency', () => {
  const entry = { id: 'sms_9', body: 'Txn USD 20 failed', amount: 20, currency: 'USD', timestamp: d(2026, 9, 5) }

  test('foreign: the form and the saved row both carry it', () => {
    expect(skippedInitial(entry)).toMatchObject({ amount: 20, type: 'DEBIT', currency: 'USD' })
    expect(skippedFields(entry, { amount: 20 })).toMatchObject({ currency: 'USD', source: 'MANUAL', external_id: 'sms_9', raw_text: entry.body })
  })

  test.each([homeCurrency(), undefined])('home or unknown currency (%p) is saved as home money', (currency) => {
    expect(skippedInitial({ ...entry, currency }).currency).toBeNull()
    expect(skippedFields({ ...entry, currency }, { amount: 20 }).currency).toBeNull()
  })
})
