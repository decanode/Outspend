// N21 against a real (in-memory) database: importing links payments, adding an account later links
// the earlier ones, and a hand-picked choice is kept. All details are made up.
import { database } from '../src/db'
import { createAccount, createCard } from '../src/data/accounts'
import { moneySummary } from '../src/services/MoneyView'
import { relinkAccounts, loadAccountSuggestions } from '../src/data/accountLinks'
import { ingestMessages } from '../src/services/TransactionManager'
import { updateTransaction } from '../src/data/transactions'
import { col, toPlain } from '../src/data/util'
import { getNetWorth } from '../src/data/balances'
import { setRegion } from '../src/regions'

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/PostChange', () => ({ afterChange: jest.fn(async () => {}), afterLiveCapture: jest.fn(async () => {}) }))

const NOW = Date.now()
const sms = (sender, body, back) => ({ sender, body, timestamp: NOW - back * 3600000 })
const rows = async () => (await col('transactions').query().fetch()).map(toPlain).sort((a, b) => a.timestamp - b.timestamp)

beforeAll(() => setRegion('IN'))
beforeEach(async () => { await database.write(() => database.unsafeResetDatabase()) })

test('payments saved before the account was set up are linked when it is added', async () => {
  await ingestMessages([
    sms('VM-HDFCBK', 'Rs 500.00 debited from A/c XX1111 to SHOP ONE', 30),
    sms('VM-HDFCBK', 'Rs 200.00 spent on HDFC Bank Debit Card x5555 at SHOP TWO', 20),
    sms('VM-AXISBK', 'Rs 900.00 spent on your Axis Bank Credit Card XX9191 at SHOP THREE', 10),
  ])
  expect((await rows()).every(r => !r.account_id && !r.card_id)).toBe(true)
  expect((await loadAccountSuggestions()).map(s => `${s.kind} ${s.short} ${s.digits}`).sort()).toEqual(['account HDFC 1111', 'card Axis 9191'])

  const bank = await createAccount({ name: 'HDFC', type: 'SAVINGS', bank: 'HDFC Bank', last4: '1111', card_digits: '5555', no_balance: true })
  expect(await relinkAccounts()).toBe(2)
  const card = await createCard({ name: 'Axis card', bank: 'Axis Bank', last4: '9191' })
  expect(await relinkAccounts()).toBe(1)

  const after = await rows()
  expect(after.map(r => [r.account_id, r.card_id, r.link_source])).toEqual([
    [bank.id, null, 'AUTO'], [bank.id, null, 'AUTO'], [null, card.id, 'AUTO'],
  ])
  expect(await loadAccountSuggestions()).toEqual([])
  expect(await relinkAccounts()).toBe(0)
})

test('a new message is linked as it arrives, and a hand-picked account is never changed', async () => {
  const first = await createAccount({ name: 'HDFC', type: 'SAVINGS', bank: 'HDFC Bank', last4: '1111', balance: 1000 })
  const other = await createAccount({ name: 'SBI', type: 'SAVINGS', bank: 'State Bank of India', last4: '2222', balance: 1000 })
  await ingestMessages([sms('VM-HDFCBK', 'Rs 50.00 debited from A/c XX1111 to SHOP ONE', 1)])
  const [tx] = await col('transactions').query().fetch()
  expect([tx.account_id, tx.link_source]).toEqual([first.id, 'AUTO'])

  await updateTransaction(tx, { account_id: other.id, link_source: 'USER' })
  expect(await relinkAccounts()).toBe(0)
  expect((await rows())[0].account_id).toBe(other.id)
})

test('an account without a balance is left out of money you have, until one is typed', async () => {
  await createAccount({ name: 'With', type: 'SAVINGS', balance: 5000, last4: '1111' })
  const blank = await createAccount({ name: 'Without', type: 'SAVINGS', last4: '2222', no_balance: true })
  await ingestMessages([sms('VM-HDFCBK', 'Rs 700.00 debited from A/c XX2222 to SHOP ONE', -1)])
  expect((await getNetWorth()).total).toBe(5000)
  expect((await col('accounts').find(blank.id)).no_balance).toBe(true)
})

test('the total is not shown as zero while no balance is known', () => {
  const blank = { id: 'a', type: 'SAVINGS', balance: 0, no_balance: true, last_reconciled_at: NOW }
  const known = { id: 'b', type: 'SAVINGS', balance: 0, no_balance: false, last_reconciled_at: NOW }
  expect(moneySummary({ accounts: [blank], cards: [], txs: [] }).totalUnknown).toBe(true)
  expect(moneySummary({ accounts: [blank, known], cards: [], txs: [] }).totalUnknown).toBe(false)
  expect(moneySummary({ accounts: [], cards: [], txs: [] }).totalUnknown).toBe(false)
})
