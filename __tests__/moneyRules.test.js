import { isCashWithdrawal, isCashReversal, pocketAccount } from '../src/services/CashPocket'
import { extractRefs, compareMessages, findStoredDuplicates } from '../src/services/DuplicateGuard'
import { extractStatedBalance, parseSmsTransaction } from '../src/services/RegexEngine'
import { balanceCheck } from '../src/services/BalanceCheck'
import { cardDue, netWorth } from '../src/services/CardDues'
import { isCardPaymentText } from '../src/services/TransferDetector'
import { accountBalance, aggregateSpend, cardSpend } from '../src/services/Analytics'
import { detectSubscriptions } from '../src/services/SubscriptionDetector'
import { setRegion } from '../src/regions'

const MIN = 60000
const DAY = 86400000
const T0 = 1760000000000

afterEach(() => setRegion('IN'))

describe('cash withdrawal wording', () => {
  test.each([
    'Rs. 560.00 withdrawn from ATM using card XX1234 on 04-10-26',
    'Rs.2000 debited from A/c XX1234 on 01-10-26 ATM-WDL. Avl Bal Rs.100',
    'Cash withdrawal of Rs 500 from A/c XX1234',
    'Rs 1000 debited from A/c XX1234 at ATM S1AW000123',
    'Cash of Rs.3,000 withdrawn using your card XX1234',
    'You made a $60.00 ATM withdrawal with card 4321',
    'Rs.500 withdrawn at HDFC ATM. If not you call the bank. Charges may apply.',
  ])('is a withdrawal: %s', (raw_text) => expect(isCashWithdrawal({ type: 'DEBIT', raw_text })).toBe(true))

  test.each([
    'Rs.23.60 debited from A/c XX1234 towards ATM withdrawal charges',
    'Rs 21 debited: ATM transaction fee for Sep',
    'Charges of Rs 150 debited for ATM usage',
    'Spent Rs.500 on HDFC Bank Card 4321 at SHOP. Change your PIN at any ATM',
    'Rs.10000 withdrawn from your mutual fund folio',
    'Paid Rs.100 to Atmosphere Cafe',
    'Spent Rs.500 at SHOP on card XX1. Cash withdrawal at ATM is now free',
    'Rs.500 debited to SHOP. Your daily cash withdrawal limit is unchanged',
  ])('stays spending: %s', (raw_text) => expect(isCashWithdrawal({ type: 'DEBIT', raw_text })).toBe(false))

  test('only a refund can be a reversal', () => {
    expect(isCashReversal({ type: 'REFUND', raw_text: 'Rs 500 reversed to A/c XX1 for failed ATM txn' })).toBe(true)
    expect(isCashReversal({ type: 'REFUND', raw_text: 'Refund of Rs 500 from SHOP' })).toBe(false)
    expect(isCashReversal({ type: 'REFUND', raw_text: 'Refund of Rs 500 from SHOP. Visit any ATM for a mini statement' })).toBe(false)
  })

  test('the pocket is the chosen cash account, else the oldest', () => {
    const list = [{ id: 'b', type: 'CASH', created_at: 2 }, { id: 'a', type: 'CASH', created_at: 1 }, { id: 's', type: 'SAVINGS', created_at: 0 }]
    expect(pocketAccount(list).id).toBe('a')
    expect(pocketAccount(list, 'b').id).toBe('b')
    expect(pocketAccount(list, 's').id).toBe('a')
    expect(pocketAccount([list[2]])).toBeNull()
  })

  test('a withdrawal is never suggested as a bill', () => {
    const rows = [0, 30, 60].map(d => ({ type: 'DEBIT', merchant: 'Cash withdrawal', amount: 2000, timestamp: T0 - d * DAY, to_account_id: 'c' }))
    expect(detectSubscriptions(rows, { now: T0 })).toEqual([])
  })
})

describe('cash pocket balances', () => {
  const bank = { id: 'b', type: 'SAVINGS', balance: 10000, last_reconciled_at: 0, last4: '1234' }
  const cash = { id: 'c', type: 'CASH', balance: 0, last_reconciled_at: 0 }
  const atm = { id: '1', type: 'DEBIT', amount: 2000, timestamp: T0, account_id: 'b', to_account_id: 'c', transfer: 'AUTO', last4: '1234' }
  const spend = { id: '2', type: 'DEBIT', amount: 500, timestamp: T0 + 1, account_id: 'c', my_share: 200 }

  test('one row moves money, only the cash payment share is spending, net worth drops by cash spent', () => {
    const txs = [atm, spend]
    expect(accountBalance(bank, txs)).toBe(8000)
    expect(accountBalance(cash, txs)).toBe(1500) // the whole payment left the pocket
    expect(aggregateSpend(txs, 0, T0 + DAY).total).toBe(200)
    expect(netWorth({ accounts: [bank, cash], cards: [], txs }).total).toBe(9500)
  })

  test('deleted, turned back into spending, or foreign: the pocket gets nothing', () => {
    expect(accountBalance(cash, [{ ...atm, is_deleted: true }])).toBe(0)
    expect(accountBalance(cash, [{ ...atm, transfer: 'NOT' }])).toBe(0)
    expect(accountBalance(cash, [{ ...atm, currency: 'USD' }])).toBe(0)
    expect(aggregateSpend([{ ...atm, transfer: 'NOT' }], 0, T0 + DAY).total).toBe(2000)
  })

  test('an unmatched source is not counted twice in net worth', () => {
    const noDigits = { ...bank, last4: null }
    const loose = { ...atm, account_id: null }
    const r = netWorth({ accounts: [noDigits, cash], cards: [], txs: [loose] })
    expect(r).toMatchObject({ total: 10000, unmatchedCash: 2000, unmatchedIds: ['1'] })
    // from an account the app does not track at all, the cash is new to the total
    expect(netWorth({ accounts: [bank, cash], cards: [], txs: [{ ...loose, last4: '9999' }] }).total).toBe(12000)
    expect(netWorth({ accounts: [cash], cards: [], txs: [loose] }).total).toBe(2000)
  })

  test('a reversed unmatched withdrawal is not taken off net worth twice', () => {
    const noDigits = { ...bank, last4: null }
    const loose = { ...atm, account_id: null }
    const back = { id: '3', type: 'REFUND', amount: 2000, timestamp: T0 + 2, to_account_id: 'c', transfer: 'AUTO', linked_transaction_id: '1' }
    expect(netWorth({ accounts: [noDigits, cash], cards: [], txs: [loose, back] })).toMatchObject({ total: 10000, unmatchedCash: 0 })
  })

  test('a cash account never lowers net worth below zero', () => {
    expect(netWorth({ accounts: [bank, cash], cards: [], txs: [spend] }).total).toBe(10000)
  })
})

const msg = (over) => ({
  amount: 250, type: 'DEBIT', currency: null, timestamp: T0, merchant: 'Swiggy', last4: null,
  source: 'SMS', sms_sender: 'VM-HDFCBK', captured_via: 'LIVE', raw_text: 'Paid Rs.250 to Swiggy', ...over,
})

describe('double-message guard', () => {
  test('finds bank references and ignores short or standing ones', () => {
    expect(extractRefs('UPI Ref 628374655012 done')).toEqual(['628374655012'])
    expect(extractRefs('UPI:628374655012. RRN no. 111122223333')).toEqual(['628374655012', '111122223333'])
    expect(extractRefs('UPI Ref No: 628374655012')).toEqual(['628374655012'])
    expect(extractRefs('Ref 12345. Ref VPA chaiwala@ybl')).toEqual([])
    expect(extractRefs('Loan Ref 000123456789; Customer Ref no 999988887777')).toEqual([])
    expect(extractRefs('Prefer 123456789012 and refund 123456789012')).toEqual([])
  })

  test('the same reference is one payment', () => {
    const a = msg({ raw_text: 'Sent Rs.250 UPI Ref 628374655012' })
    const b = msg({ raw_text: 'You paid 250. UPI Ref: 628374655012', sms_sender: 'VM-APP', timestamp: T0 + 40 * MIN })
    expect(compareMessages(a, b)).toEqual({ level: 'SAME', reason: 'REF' })
    expect(compareMessages({ ...a, last4: '1111' }, { ...b, last4: '2222' }).level).toBe('SUSPECT')
    expect(compareMessages(a, { ...b, timestamp: T0 + 121 * MIN })).toBeNull()
    expect(compareMessages(a, { ...b, amount: 251 })).toBeNull()
    expect(compareMessages(a, { ...b, type: 'CREDIT' })).toBeNull()
    expect(compareMessages(a, { ...b, currency: 'USD' })).toBeNull()
  })

  test('without proof it is only a suspicion, and two identical purchases are never merged', () => {
    expect(compareMessages(msg(), msg({ timestamp: T0 + MIN })).level).toBe('SUSPECT')
    expect(compareMessages(msg(), msg({ timestamp: T0 + 1000 })).level).toBe('SUSPECT') // same path
    expect(compareMessages(msg(), msg({ sms_sender: 'AX-SWIGGY', merchant: 'Unknown Vendor', raw_text: 'Payment of Rs 250 received', timestamp: T0 + 5 * MIN })).level).toBe('SUSPECT')
    expect(compareMessages(msg(), msg({ timestamp: T0 + 11 * MIN }))).toBeNull()
    expect(compareMessages(msg(), msg({ merchant: 'Zomato', raw_text: 'x', timestamp: T0 + MIN }))).toBeNull()
    expect(compareMessages(msg({ last4: '1111' }), msg({ last4: '2222', timestamp: T0 + MIN }))).toBeNull()
  })

  test('one sender with two different references means two payments; two senders are only suspected', () => {
    const a = msg({ raw_text: 'Paid 250 UPI Ref 111111111111' })
    const b = msg({ raw_text: 'Paid 250 UPI Ref 222222222222', timestamp: T0 + MIN })
    expect(compareMessages(a, b)).toBeNull()
    expect(compareMessages(a, { ...b, sms_sender: 'OTHER' }).level).toBe('SUSPECT')
  })

  test('one text read live and from the inbox is one message', () => {
    expect(compareMessages(msg(), msg({ captured_via: 'INBOX', timestamp: T0 + 4000 }))).toEqual({ level: 'SAME', reason: 'REDELIVERY' })
    expect(compareMessages(msg(), msg({ captured_via: 'INBOX', timestamp: T0 + 3 * MIN })).level).toBe('SUSPECT')
  })

  test('old history: pairs are listed once and judged rows are left out', () => {
    const rows = [0, 1, 2].map(i => ({ ...msg({ timestamp: T0 + i * MIN }), id: `${i}` }))
    expect(findStoredDuplicates(rows)).toEqual([{ duplicateId: '1', originalId: '0', strong: false }])
    expect(findStoredDuplicates([rows[0], { ...rows[1], dup_state: 'KEPT' }])).toEqual([])
    expect(findStoredDuplicates([rows[0], { ...rows[1], source: 'MANUAL' }])).toEqual([])
  })
})

describe('stated balance', () => {
  test.each([
    ['Paid Rs.320 to Uber India. Updated Balance: Rs.1,280', 1280],
    ['debited by Rs.2,500.00 to MEDPLUS. Avl Bal Rs.45,000.00', 45000],
    ['credited by NEFT. Avl bal Rs.2,40,000.00', 240000],
    ['UPI Ref 628374655. Avl Bal Rs.50,000', 50000],
    ['Rs 10 debited. Available Balance in your A/c XX1234 is INR 900.50', 900.5],
    ['Rs 10 debited. Avl Bal: 700.00', 700],
    ['Rs 10 debited. Clear Bal - Rs 12', 12],
    ['Rs 10 debited. Bal Rs.99 .', 99],
  ])('%s', (body, expected) => expect(extractStatedBalance(body)).toBe(expected))

  test.each([
    'Spent Rs.1,499 On Card 4321. Avl Lmt Rs.98,501',
    'Rs 10 debited. Minimum balance Rs 10,000 required',
    'Outstanding balance Rs 5,000',
    'Credit card balance Rs 5,000',
    'Rs 10 debited. Avl Bal Rs.-500.00',
    'Rs 10 debited. Avl Bal Rs 500.00 Dr',
    'Rs 10 debited. Balance 12-10-26 is available',
    'Rs 10 debited. Avl Bal USD 500',
    'Avl Bal Rs 500. Total Bal Rs 900',
    'Balance transfer of Rs 500 done',
    'Rs 10 debited',
  ])('nothing from: %s', (body) => expect(extractStatedBalance(body)).toBeNull())

  test('works for another country and is never read as the amount', () => {
    expect(extractStatedBalance('You spent $5.00. Available balance: $1,234.56', setRegion('US'))).toBe(1234.56)
    setRegion('IN')
    expect(parseSmsTransaction('VM-HDFCBK', 'Avl Bal Rs.45,000.00. Rs.100 debited from A/c XX1234', T0).amount).toBe(100)
  })

  const account = { id: 'a', type: 'SAVINGS', balance: 1000, last_reconciled_at: T0 - DAY, last4: '1234' }
  const row = (id, ts, bal, over = {}) => ({
    id, type: 'DEBIT', amount: 100, timestamp: ts, account_id: 'a', last4: '1234', source: 'SMS',
    raw_text: `Rs.100 debited from A/c XX1234. Avl Bal Rs.${bal}`, ...over,
  })

  test('compares at the time of the message and ignores later payments', () => {
    const txs = [row('1', T0, 900), { ...row('2', T0 + MIN, 0), raw_text: 'Rs.100 debited' }]
    expect(balanceCheck(account, txs)).toMatchObject({ status: 'match', stated: 900, appBalance: 900, gap: 0 })
    expect(balanceCheck(account, [row('1', T0, 850)])).toMatchObject({ status: 'gap', gap: -50 })
  })

  test('the newest message wins whatever the order of import', () => {
    const txs = [row('new', T0 + MIN, 800), row('old', T0, 5)]
    expect(balanceCheck(account, txs)).toMatchObject({ stated: 800, txId: 'new', status: 'match' })
  })

  test('needs a unique last4, and never overrides a newer figure of yours', () => {
    const txs = [row('1', T0, 850)]
    expect(balanceCheck({ ...account, last4: null }, txs).status).toBe('none')
    expect(balanceCheck({ ...account, last4: '9999' }, txs).status).toBe('none')
    expect(balanceCheck({ ...account, type: 'CASH' }, txs).status).toBe('none')
    expect(balanceCheck(account, txs, { cards: [{ id: 'k', last4: '1234' }] }).status).toBe('ambiguous')
    expect(balanceCheck({ ...account, last_reconciled_at: T0 + 1 }, txs).status).toBe('older')
    expect(balanceCheck(account, [row('1', T0, 850, { is_deleted: true })]).status).toBe('none')
    expect(balanceCheck(account, [row('1', T0, 850, { captured_via: 'SHARED' })]).status).toBe('none')
  })
})

describe('card dues', () => {
  const card = { id: 'k', billing_day: 1, opening_due: null, opening_due_at: null }
  const tx = (id, type, amount, day, raw_text = '') => ({ id, type, amount, timestamp: T0 + day * DAY, card_id: 'k', raw_text })

  test('recognises bill payment notices but not purchases made with a card', () => {
    expect(isCardPaymentText('Rs.5,000.00 paid towards your HDFC Bank Credit Card XX4321 via autopay')).toBe(true)
    expect(isCardPaymentText('Your autopay of Rs.5,000 for HDFC credit card was successful')).toBe(true)
    expect(isCardPaymentText('Payment of Rs.599 made to NETFLIX using HDFC Bank Card XX1234')).toBe(false)
    expect(isCardPaymentText('Payment of Rs.599 to NETFLIX using your HDFC Credit Card XX1234')).toBe(false)
    expect(isCardPaymentText('Rs 100 paid to CC Avenue')).toBe(false)
    expect(isCardPaymentText('Spent Rs 500 on Card XX1 at SHOP. Credit card bill payment is easy in our app')).toBe(false)
  })

  test('opening due + spends - payments and refunds, across billing cycles', () => {
    const txs = [
      tx('0', 'DEBIT', 999, -40), // before the stated due: already inside it
      tx('1', 'DEBIT', 3000, 1), tx('2', 'DEBIT', 700, 40), tx('3', 'REFUND', 200, 41), tx('4', 'CREDIT', 4000, 45),
      { ...tx('5', 'DEBIT', 50, 46), currency: 'USD' }, { ...tx('6', 'DEBIT', 80, 46), is_deleted: true },
    ]
    expect(cardDue({ ...card, opening_due: 1000, opening_due_at: T0 }, txs)).toMatchObject({ outstanding: 500, spend: 3700, payments: 4000, credits: 200, estimated: false })
  })

  test('without a stated due it is an estimate and old-bill payments do not eat later spending', () => {
    const txs = [tx('1', 'CREDIT', 9000, 0), tx('2', 'DEBIT', 400, 1)]
    expect(cardDue(card, txs)).toMatchObject({ outstanding: 400, estimated: true })
  })

  test('a payment reported by bank and card issuer counts once; two real payments count twice', () => {
    const notice = tx('n', 'DEBIT', 5000, 2, 'Rs.5000 paid towards your HDFC Bank Credit Card XX4321')
    const issuer = tx('i', 'CREDIT', 5000, 3, 'Payment of Rs.5000 received on your Card XX4321')
    const base = { ...card, opening_due: 12000, opening_due_at: T0 }
    expect(cardDue(base, [notice, issuer]).outstanding).toBe(7000)
    expect(cardDue(base, [notice]).outstanding).toBe(7000)
    expect(cardDue(base, [issuer, { ...issuer, id: 'j' }]).outstanding).toBe(2000)
    // a due typed in between the two reports already includes the payment
    expect(cardDue({ ...card, opening_due: 7000, opening_due_at: T0 + 2.5 * DAY }, [notice, issuer]).outstanding).toBe(7000)
    expect(cardSpend(card, [notice], T0 + 4 * DAY)).toBe(0)
  })

  test('net worth subtracts the whole outstanding', () => {
    const r = netWorth({
      accounts: [{ id: 'a', type: 'SAVINGS', balance: 10000, last_reconciled_at: T0 }],
      cards: [{ ...card, opening_due: 6000, opening_due_at: T0 }], txs: [tx('1', 'DEBIT', 500, 90)],
    })
    expect(r).toMatchObject({ assets: 10000, dues: 6500, total: 3500 })
  })
})
