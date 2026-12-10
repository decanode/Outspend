// N21: linking bank messages to the user's accounts and cards. All names, digits and amounts are made up.
import { digitMentions, matchAccount, suggestAccounts, planRelink, findBank, bankTerms } from '../src/services/AccountMatcher'
import { setRegion } from '../src/regions'

beforeAll(() => setRegion('IN'))

const account = (id, bank, last4, extra = {}) => ({ id, name: `${bank} account`, type: 'SAVINGS', bank, aliases: null, last4, card_digits: null, ...extra })
const card = (id, bank, last4, extra = {}) => ({ id, name: `${bank} card`, bank, aliases: null, last4, ...extra })
const msg = (raw_text, sms_sender, type = 'DEBIT', extra = {}) => ({ raw_text, sms_sender, type, ...extra })

const hdfc = account('a1', 'HDFC Bank', '1111', { card_digits: '5555, 6666' })
const sbi = account('a2', 'State Bank of India', '2222')
const boi = account('a3', 'Bank of India', '3333')
const kotakCard = card('c1', 'Kotak Mahindra Bank', '4444')
const hdfcCard = card('c2', 'HDFC Bank', '7777')
const cash = { id: 'cash', name: 'Cash', type: 'CASH', last4: null }
const ACCOUNTS = [hdfc, sbi, boi, cash]
const CARDS = [kotakCard, hdfcCard]
const match = (row, accounts = ACCOUNTS, cards = CARDS) => {
  const m = matchAccount(row, accounts, cards)
  return m ? m.account_id || m.card_id : null
}

test.each([
  ['Rs 500 debited from A/c XX1111 on 30-11-26', [['account', '1111']]],
  ['Sent Rs.250 From HDFC Bank A/C *1111 To SHOP', [['account', '1111']]],
  ['INR 99 debited from a/c no. XXXXXX111 via UPI', [['account', '111']]],
  ['Rs 1200 spent on your Kotak Bank Credit Card x4444 at SHOP', [['creditcard', '4444']]],
  ['Spent Rs 300 on HDFC Bank Debit Card ending 5555 from a/c XX1111', [['debitcard', '5555'], ['account', '1111']]],
  ['Acct XX222 is debited with INR 40.00', [['account', '222']]],
  ['Account number 123456789012 credited by Rs 10', [['account', '9012']]],
  ['Rs 75 debited from XX1111', [['any', '1111']]],
  ['You paid with your card. Rs 500 on 30-11-26', []],
  ['Min bal in your account is Rs 5000', []],
])('reads the endings in: %s', (text, expected) => {
  expect(digitMentions(text).map(m => [m.kind, m.digits])).toEqual(expected)
})

test.each([
  ['a bank account by its ending', msg('Rs 500 debited from A/c XX1111', 'VM-HDFCBK'), 'a1'],
  ['three digits are enough', msg('INR 99 debited from a/c XX111', 'AX-HDFCBK-S'), 'a1'],
  ['a debit card belongs to its account', msg('Rs 300 spent on Debit Card x6666', 'VM-HDFCBK'), 'a1'],
  ['a debit card not typed in, with the account named after it', msg('Rs 300 spent on Debit Card x9999 from a/c XX1111', 'VM-HDFCBK'), 'a1'],
  ['a credit card', msg('Rs 1200 spent on your Kotak Bank Credit Card x4444', 'VM-KOTAKB'), 'c1'],
  ['a plain card that is a credit card', msg('Rs 80 spent on Card x7777 at SHOP', 'VM-HDFCBK'), 'c2'],
  ['the card side of a bill payment', msg('Payment of INR 900 is credited to your Kotak Bank Credit Card x4444', 'VM-KOTAKB', 'CREDIT'), 'c1'],
  ['the bank side of a bill payment stays with the account', msg('Rs 900 debited from a/c XX1111 towards your credit card XX4444 bill', 'VM-HDFCBK'), 'a1'],
  ['the first account named, not the other side', msg('Rs 100 debited from a/c XX1111 and credited to a/c XX2222', 'VM-HDFCBK'), 'a1'],
  ['no ending: the only account of that bank', msg('Rs 60 debited from your account via UPI', 'VM-SBIUPI'), 'a2'],
  ['no ending: Bank of India is not State Bank of India', msg('Rs 60 debited from your account', 'VM-BOIIND'), 'a3'],
  ['a pasted message has no sender: the text names the bank', msg('Rs 60 debited from your State Bank of India account', null), 'a2'],
  ['no ending: credit card wording picks the card', msg('Rs 450 spent on your HDFC Bank Credit Card', 'VM-HDFCBK'), 'c2'],
])('links %s', (_, row, expected) => expect(match(row)).toBe(expected))

test.each([
  ['an ending that is not set up, even from a known bank', msg('Rs 500 debited from A/c XX9090', 'VM-HDFCBK')],
  ['another bank\'s message with the same ending', msg('Rs 500 debited from A/c XX1111', 'VM-ICICIB')],
  ['the other side is not claimed when yours is unknown', msg('Rs 100 debited from a/c XX9090 and credited to a/c XX2222', 'VM-HDFCBK')],
  ['a payment address is the other side\'s bank', msg('Rs 20 paid to friend@oksbi via UPI', 'VM-SHOPCO')],
  ['a message naming no bank and no ending', msg('Rs 20 paid via UPI', 'VM-SHOPCO')],
  ['a bank wording with neither side clear', msg('HDFC Bank: Rs 20 paid', 'VM-HDFCBK')],
  ['cash is never matched', msg('Rs 20 cash', 'VM-SHOPCO')],
])('leaves unlinked: %s', (_, row) => expect(match(row)).toBeNull())

test('two accounts with the same ending are told apart by the bank, else left alone', () => {
  const twins = [account('x', 'HDFC Bank', '1234'), account('y', 'ICICI Bank', '1234')]
  expect(match(msg('Rs 5 debited from a/c XX1234', 'VM-ICICIB'), twins, [])).toBe('y')
  expect(match(msg('Rs 5 debited from a/c XX1234', 'VM-SHOPCO'), twins, [])).toBeNull()
})

test('typed short names work for a bank that is not listed', () => {
  const local = account('z', 'Village Co-op Bank', null, { aliases: 'VCOOP, Village Coop' })
  expect(match(msg('Rs 5 debited from your account', 'VM-VCOOPB'), [local], [])).toBe('z')
  expect(match(msg('Village Coop account debited Rs 5', null), [local], [])).toBe('z')
})

test('an older account with only a name and digits still links', () => {
  const old = { id: 'o', name: 'Kotak cc', limit: 1, last4: '4444' }
  expect(bankTerms(old)).toContain('Kotak')
  expect(match(msg('Rs 1200 spent on your Credit Card x4444', 'VM-KOTAKB'), [], [old])).toBe('o')
})

test('a bank is found by name or short name', () => {
  expect(findBank('SBI').name).toBe('State Bank of India')
  expect(findBank('Bank of India').name).toBe('Bank of India')
  expect(findBank('my union bank of india salary').name).toBe('Union Bank of India')
  expect(findBank('Savings account')).toBeNull()
})

test('suggests accounts seen in messages, most used first, and not ones already set up', () => {
  const rows = [
    msg('Rs 1 debited from a/c XX8080', 'VM-ICICIB'), msg('Rs 2 debited from a/c XX8080', 'VM-ICICIB'),
    msg('Rs 3 spent on Axis Bank Credit Card XX9191', 'VM-AXISBK'),
    msg('Rs 4 spent on Card x7070', 'VM-AXISBK'), // could be either kind: not offered
    msg('Rs 5 debited from A/c XX1111', 'VM-HDFCBK'), // already set up
  ].map((r, i) => ({ ...r, id: `r${i}`, is_deleted: false }))
  expect(suggestAccounts(rows, ACCOUNTS, CARDS).map(s => [s.kind, s.short, s.digits, s.count])).toEqual([
    ['account', 'ICICI', '8080', 2], ['card', 'Axis', '9191', 1],
  ])
})

test('relinking fills empty links and keeps what the user or an older version set', () => {
  const row = (id, extra = {}) => ({ id, ...msg('Rs 500 debited from A/c XX1111', 'VM-HDFCBK'), account_id: null, card_id: null, link_source: null, is_deleted: false, ...extra })
  const changes = planRelink([
    row('empty'),
    row('chosen', { account_id: 'a2', link_source: 'USER' }),
    row('cleared', { link_source: 'USER' }),
    row('older', { account_id: 'a2' }),
    row('app-linked', { account_id: 'a2', link_source: 'AUTO' }),
    row('dangling', { account_id: 'gone' }),
    row('deleted', { is_deleted: true }),
    row('manual', { raw_text: null }),
  ], ACCOUNTS, CARDS)
  expect(changes.map(c => c.id)).toEqual(['empty', 'app-linked', 'dangling'])
  expect(changes.every(c => c.account_id === 'a1' && c.link_source === 'AUTO')).toBe(true)
})
