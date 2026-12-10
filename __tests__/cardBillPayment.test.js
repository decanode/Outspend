// A card bill payment seen from the card's side is the user's own money, never income.
// All card digits and amounts here are made up.
import { analyzeSms } from '../src/services/RegexEngine'
import { planIngest } from '../src/services/IngestPlanner'
import { looksLikeTransfer, isCardReceiptNotice } from '../src/services/TransferDetector'
import { effectiveKind, isCardBillReceipt, KIND } from '../src/services/MoneyKind'
import { incomeEntries, spendEntries } from '../src/services/Analytics'
import { filterTransactions, DEFAULT_FILTERS } from '../src/services/LedgerFilter'
import { amountLook, rowSubtitle } from '../src/services/ActivityView'
import { howPaid, sourceLabel, transferNote } from '../src/services/PaymentScreen'
import { setRegion } from '../src/regions'

const NOW = new Date(2026, 10, 30, 17, 51).getTime()
const WINDOW = [NOW - 86400000, NOW + 86400000]

const BILL_PAYMENTS = [
  'Payment of INR 12345.67 is credited to your Kotak Bank Credit Card x1234 on 30-NOV-2026 . Available Credit limit is INR 500000.',
  'Payment of Rs 5,000.00 has been received on your HDFC Bank Credit Card ending 1234 on 30-11-26.',
  'We have credited your SBI Credit Card ending 1234 with Rs.5000.00 towards payment on 30/11/26.',
  'Rs 5000.00 credited to your ICICI Bank Credit Card XX1234 on 30-Nov-26 towards payment.',
  'INR 5000 payment credited to your Axis Bank Credit Card no. XX1234. Available limit INR 90000.',
  'HDFC Bank Cardmember, Online Payment of Rs.5000.00 vide Ref# AB12 was credited to your card ending 1234 On 01/DEC/2026.',
  'Your payment of Rs 5,000.00 for SBI Credit Card ending 1234 has been credited on 01/12/26.',
  'Payment of Rs 5000 has been posted to your Axis Bank Card XX1234.',
  'We have received your payment of INR 5000.00 on your IndusInd Bank Credit Card XX1234.',
  'Thank you for the payment of Rs.5000 towards your RBL Bank Card ending 1234.',
  'Received payment of INR 5,000.00 for your ICICI Bank Credit Card XX1234 through BBPS.',
  'Dear Customer, Rs.5000.00 has been credited to your Card XX1234 towards payment received.',
  'Your Kotak Credit Card XX1234 has been credited with INR 5000.00 as payment.',
  'Payment received: INR 5000.00 credited to Card no. XX1234 via NEFT.',
  'Your credit card payment of Rs 5000 is successful. Amount credited to card ending 1234.',
]

const NOT_BILL_PAYMENTS = [
  'Rs 450 cashback credited to your HDFC Bank Credit Card ending 1234.',
  'Refund of Rs 999 for your payment to a shop is credited to your ICICI Bank Credit Card XX1234.',
  'Salary of Rs 50000 credited to your a/c XX9999. Pay your credit card bill in the app.',
  'Rs 2000 payment received from a friend, credited to your a/c XX9999.',
  'We have received your payment of Rs 500 for order 123 made with card ending 1234.',
  'Payment of Rs 500 received from your Card XX1234 at SHOP.',
  'Rs 500 spent on your HDFC Bank Credit Card XX1234 at SHOP. Pay your bill on time.',
  'Rs 900 debited from a/c XX9999 towards your credit card XX1234 payment.',
  'Payment of Rs 700 received. Credited to your a/c XX9999. Apply for a credit card today.',
]

const rowFrom = (body, extra = {}) => {
  const { tx } = analyzeSms('VM-HDFCBK', body, NOW)
  return {
    ...tx, id: 'r1', created_at: NOW, card_id: null, account_id: null, is_deleted: false, kind: null,
    transfer: looksLikeTransfer(`${tx.merchant} ${body}`) ? 'AUTO' : null, ...extra,
  }
}

beforeAll(() => setRegion('IN'))

test.each(BILL_PAYMENTS)('is neither income nor spending: %s', (body) => {
  const row = rowFrom(body)
  expect(effectiveKind(row)).toBe(KIND.TRANSFER)
  expect(isCardBillReceipt(row)).toBe(true)
  expect(incomeEntries([row], ...WINDOW)).toHaveLength(0)
  expect(spendEntries([row], ...WINDOW)).toHaveLength(0)
  expect(filterTransactions([row], { ...DEFAULT_FILTERS, type: 'CREDIT' })).toHaveLength(0)
  expect(amountLook(row)).toEqual({ sign: '', gain: false })
})

test.each(NOT_BILL_PAYMENTS)('is not taken for a bill payment: %s', (body) => {
  expect(isCardReceiptNotice(body)).toBe(false)
})

test('a payment saved before its wording was known is no longer income', () => {
  const old = rowFrom(BILL_PAYMENTS[2], { transfer: null })
  expect(effectiveKind(old)).toBe(KIND.TRANSFER)
  expect(incomeEntries([old], ...WINDOW)).toHaveLength(0)
})

test('the user can still say it was not a transfer', () => {
  expect(effectiveKind(rowFrom(BILL_PAYMENTS[2], { transfer: 'NOT' }))).toBe(KIND.INCOME)
  expect(effectiveKind(rowFrom(BILL_PAYMENTS[2], { transfer: null, kind: KIND.INCOME }))).toBe(KIND.INCOME)
})

test('a new bill payment is named and is not asked about', () => {
  const body = BILL_PAYMENTS[0]
  const plan = planIngest([{ sender: 'VM-KOTAKB', body, timestamp: NOW }], { existing: [], rules: [], accounts: [], cards: [] })
  expect(plan.creates).toHaveLength(1)
  expect(plan.creates[0]).toMatchObject({ merchant: 'Card bill payment', needs_review: false, transfer: 'AUTO' })
})

test('the payment page and list do not call it money received', () => {
  const row = rowFrom(BILL_PAYMENTS[0], { payment_mode: 'CARD' })
  expect(howPaid(row)[0]).toBe('Card bill paid, payment mode: CARD')
  expect(sourceLabel(row)).toBe('Card paid')
  expect(transferNote(row)).toBe('Card bill paid. Card purchases count as spending when you make them, so this is not counted again. Add any missing purchases.')
  expect(rowSubtitle(row)).toContain('Card bill paid, not income or spending')
})

test('real income still shows as income', () => {
  const salary = rowFrom(NOT_BILL_PAYMENTS[2])
  expect(effectiveKind(salary)).toBe(KIND.INCOME)
  expect(filterTransactions([salary], { ...DEFAULT_FILTERS, type: 'CREDIT' })).toHaveLength(1)
  expect(amountLook(salary)).toEqual({ sign: '+', gain: true })
})

test('money arriving on a saved card is never income, whatever the words', () => {
  const unknown = { id: 'u', type: 'CREDIT', amount: 900, timestamp: NOW, merchant: 'Bank', raw_text: 'INR 900 adj on your card.', card_id: 'c1', account_id: null, transfer: null, kind: null, is_deleted: false }
  expect(effectiveKind(unknown)).toBe(KIND.TRANSFER)
  expect(incomeEntries([unknown], ...WINDOW)).toHaveLength(0)
  expect(amountLook(unknown).gain).toBe(false)
  expect(effectiveKind({ ...unknown, kind: KIND.INCOME })).toBe(KIND.INCOME) // the user's own choice still wins
})

test('a card notice saved earlier as money out is not spending', () => {
  const body = 'Payment of Rs 5000 has been posted to your Axis Bank Card XX1234.'
  const old = { ...rowFrom(body), type: 'DEBIT', transfer: null }
  expect(spendEntries([old], ...WINDOW)).toHaveLength(0)
  expect(rowFrom(body).type).toBe('CREDIT')
})
