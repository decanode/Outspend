// T15B: N10 money passing through, and the v6 -> v7 upgrade. All names and amounts are made up.
import { Database, appSchema, tableSchema } from '@nozbe/watermelondb'
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs'
import schema from '../src/db/schema'
import migrations from '../src/db/migrations'
import { database } from '../src/db'
import { setRegion } from '../src/regions'
import { aggregateSpend, incomeTotal, investedTotal, accountBalance } from '../src/services/Analytics'
import { budgetStatus } from '../src/services/Budgets'
import { safeToSpend } from '../src/services/SafeToSpend'
import { isSalaryCredit } from '../src/services/PayCycle'
import { detectSalary } from '../src/services/Planning'
import { detectSubscriptions } from '../src/services/SubscriptionDetector'
import { detectAnomalies } from '../src/services/Anomaly'
import { netWorth, cardDue } from '../src/services/CardDues'
import { firstCapturedDay } from '../src/services/DayMath'
import { signedSpend } from '../src/services/LedgerFilter'
import { toCsv } from '../src/services/ExportFormat'
import { passTotals, dueSoon, passReminders, heldDeduction } from '../src/services/PassThrough'
import { buildBackupObject, restoreBackupObject } from '../src/services/Backup'
import {
  fetchPass, createRecord, addLeg, updateLeg, removeLeg, deleteRecord, reopenRecord, closeRecord, writeOff, undoWriteOff,
  replaceHandLeg, rejectHandMatch, listHandMatches, listLegSuggestions, linkableAmount, syncPass,
} from '../src/data/pass'
import { createTransaction, softDeleteTransaction, restoreTransaction, updateTransaction, wipeAllData } from '../src/data/transactions'
import { setSplits } from '../src/data/splits'
import { mergeDuplicate, unmergeDuplicate } from '../src/data/duplicates'
import { getNetWorth } from '../src/data/balances'
import { toPlain, col } from '../src/data/util'
const Transaction = require('../src/db/models/Transaction').default

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/Settings', () => {
  let state = {}
  return { getSettings: async () => state, updateSettings: async (p) => { state = { ...state, ...p }; return state } }
})

setRegion('IN')

const at = (day) => new Date(2026, 9, day, 12).getTime()
const START = new Date(2026, 9, 1).getTime()
const END = new Date(2026, 10, 1).getTime()

const all = async () => (await col('transactions').query().fetch()).map(toPlain)
const liveRows = async () => (await all()).filter(t => !t.is_deleted)
const totals = async () => {
  const txs = await liveRows()
  return { spent: aggregateSpend(txs, START, END).total, income: incomeTotal(txs, START, END), invested: investedTotal(txs, START, END) }
}
const summaryOf = async (id) => (await fetchPass()).summaries.find(s => s.id === id)
const pay = (amount, day, extra = {}) =>
  createTransaction({ amount, timestamp: at(day), merchant: 'Person A', category: 'Shopping', source: 'SMS', ...extra })
const account = (balance = 100000) => database.write(() => col('accounts').create(a => {
  a.name = 'Test Bank'; a.type = 'SAVINGS'; a.balance = balance; a.last_reconciled_at = 0; a.created_at = 1
}))
const card = (extra = {}) => database.write(() => col('credit_cards').create(c => {
  c.name = 'Test Card'; c.limit = 50000; c.current_spend = 0
  Object.assign(c, extra)
}))
const record = async (fields = {}) => (await createRecord({ title: 'Hand-over A', person: 'Person A', lender: 'Lender B', ...fields })).id
const leg = async (recordId, fields) => {
  const res = await addLeg(recordId, fields)
  expect(res).toMatchObject({ ok: true })
  return res.id
}

beforeEach(async () => { await wipeAllData() })

describe('upgrade from v6', () => {
  const NEW_TABLES = ['pass_records', 'pass_legs']
  const schemaV6 = appSchema({
    version: 6,
    tables: Object.values(schema.tables)
      .filter(t => !NEW_TABLES.includes(t.name))
      .map(t => tableSchema({ name: t.name, columns: t.columnArray.filter(c => !['pass_amount', 'gain_amount'].includes(c.name)) })),
  })

  test('keeps every value and every total', async () => {
    const before = new LokiJSAdapter({
      useWebWorker: false, useIncrementalIndexedDB: false, dbName: 'upgrade7', schema: schemaV6,
      migrations: { ...migrations, sortedMigrations: migrations.sortedMigrations.filter(m => m.toVersion <= 6), maxVersion: 6 },
    })
    const old = new Database({ adapter: before, modelClasses: [Transaction] })
    const rows = [
      { id: 'a', amount: 900, type: 'DEBIT', my_share: 300 },
      { id: 'b', amount: 5000, type: 'CREDIT' },
      { id: 'c', amount: 200, type: 'REFUND', linked_transaction_id: 'a' },
      { id: 'd', amount: 700, type: 'DEBIT', kind: 'INVEST', kind_source: 'USER' },
    ].map(r => ({ merchant: 'Shop', timestamp: at(3), source: 'SMS', needs_review: false, is_deleted: false, ...r }))
    await old.write(async () => {
      for (const row of rows) {
        await old.collections.get('transactions').create(r => {
          r._raw.id = row.id
          for (const [k, v] of Object.entries(row)) if (k !== 'id') r._setRaw(k, v)
        })
      }
    })
    const measure = (txs) => [aggregateSpend(txs, START, END).total, incomeTotal(txs, START, END), investedTotal(txs, START, END)]
    const expected = measure(rows)

    const upgraded = new Database({ adapter: await before.testClone({ schema, migrations }), modelClasses: [Transaction] })
    const stored = await Promise.all(rows.map(r => upgraded.collections.get('transactions').find(r.id)))
    stored.forEach((model, i) => {
      for (const [k, v] of Object.entries(rows[i])) if (k !== 'id') expect(model[k]).toBe(v)
      expect(model.pass_amount ?? null).toBeNull()
    })
    expect(measure(stored.map(m => ({ ...Object.fromEntries(Object.keys(schema.tables.transactions.columns).map(c => [c, m[c]])), id: m.id })))).toEqual(expected)
    expect(expected[0]).toBeCloseTo(300 - 200 / 3, 6)
    expect(expected.slice(1)).toEqual([5000, 700])
  })
})

describe('the full story', () => {
  test('borrow, lend, return with interest by hand, repay with interest: net zero', async () => {
    const bank = await account()
    await pay(250, 2, { merchant: 'Cafe' })
    const borrowed = await pay(20000, 3, { type: 'CREDIT', merchant: 'Lender B', account_id: bank.id })
    const lent = await pay(20000, 4, { account_id: bank.id })
    const base = { spent: 250, income: 0, invested: 0 }
    const id = await record({ return_date: at(20), repay_date: at(22) })

    await leg(id, { role: 'BORROWED', transactionId: borrowed.id, principal: 20000 })
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 20000 })
    expect(await totals()).toEqual(base)
    expect(await summaryOf(id)).toMatchObject({ closed: false, personOwes: 20000, youOwe: 20000, held: 0 })

    await leg(id, { role: 'RETURNED', principal: 20000, extra: 400, timestamp: at(10), accountId: bank.id })
    // Open: the interest does not count yet, but the account moved.
    expect(await totals()).toEqual(base)
    let s = await summaryOf(id)
    expect(s).toMatchObject({ personOwes: 0, youOwe: 20000, held: 20000, extraReceived: 400, netCounted: 0, returnSettled: true, repaySettled: false })
    expect(accountBalance(toPlain(bank), await liveRows())).toBe(100000 + 20400)
    const worth = await getNetWorth()
    expect(worth).toMatchObject({ assets: 120400, heldForLender: 20000, total: 100400 })

    const repaid = await pay(20400, 12, { merchant: 'Lender B', account_id: bank.id })
    await leg(id, { role: 'REPAID', transactionId: repaid.id, principal: 20000, extra: 400 })
    s = await summaryOf(id)
    expect(s).toMatchObject({ closed: true, extraReceived: 400, extraPaid: 400, net: 0, held: 0 })
    expect(await totals()).toEqual(base)
    expect((await liveRows()).filter(t => t.source === 'PASS')).toHaveLength(0)
    expect((await getNetWorth()).total).toBe(100000)
    expect(await syncPass()).toBe(0) // nothing left to change
  })

  test('part payments, then a gain counted once at the last leg; reopening removes it', async () => {
    const lent = await pay(1000, 3)
    const back1 = await pay(400, 5, { type: 'CREDIT' })
    const back2 = await pay(700, 9, { type: 'CREDIT' })
    const id = await record()
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 1000 })
    await leg(id, { role: 'RETURNED', transactionId: back1.id, principal: 400 })
    expect(await summaryOf(id)).toMatchObject({ personOwes: 600, closed: false })
    await leg(id, { role: 'RETURNED', transactionId: back2.id, principal: 600, extra: 100 })
    expect(await totals()).toMatchObject({ spent: 0, income: 100 })
    const net = (await liveRows()).find(t => t.source === 'PASS')
    expect(net).toMatchObject({ type: 'CREDIT', amount: 100, timestamp: at(9), account_id: null })
    expect(incomeTotal(await liveRows(), at(9), at(9) + 1)).toBe(100)

    expect(await reopenRecord(id)).toEqual({ ok: true })
    expect(await totals()).toMatchObject({ spent: 0, income: 0 })
    expect(await closeRecord(id)).toEqual({ ok: true })
    expect(await totals()).toMatchObject({ income: 100 })
  })

  test('a loss counts as spending once; returning too much principal keeps it open', async () => {
    const lent = await pay(1000, 3)
    const back = await pay(1200, 4, { type: 'CREDIT' })
    const fee = await pay(1030, 6)
    const borrowed = await pay(1000, 2, { type: 'CREDIT' })
    const id = await record()
    await leg(id, { role: 'BORROWED', transactionId: borrowed.id, principal: 1000 })
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 1000 })
    const returned = await leg(id, { role: 'RETURNED', transactionId: back.id, principal: 1200 })
    await leg(id, { role: 'REPAID', transactionId: fee.id, principal: 1000, extra: 30 })
    expect(await summaryOf(id)).toMatchObject({ closed: false, over: { returned: 200, repaid: 0 } })
    await updateLeg(returned, { principal: 1000, extra: 0 })
    // The 200 no longer linked counts as ordinary income; the record loses 30.
    expect(await totals()).toMatchObject({ spent: 30, income: 200 })
  })

  test('part linking: the rest of the payment keeps counting, and unlinking restores everything', async () => {
    const lent = await pay(1000, 3)
    const money = await pay(5000, 4, { type: 'CREDIT' })
    const strip = ({ pass_amount, ...t }) => ({ ...t, pass_amount: pass_amount || null })
    const original = (await all()).map(strip)
    const id = await record()
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 600 })
    await leg(id, { role: 'BORROWED', transactionId: money.id, principal: 3000 })
    expect(await totals()).toEqual({ spent: 400, income: 2000, invested: 0 })
    const txs = await liveRows()
    expect(budgetStatus([{ id: 'b', category: 'ALL', amount: 1000 }], aggregateSpend(txs, START, END), END).overall.spent).toBe(400)
    expect(signedSpend(txs.find(t => t.id === lent.id))).toBe(400)
    expect(toCsv([txs.find(t => t.id === lent.id)]).trim().endsWith(',600,')).toBe(true) // Passing through, then an empty Profit part
    expect(await deleteRecord(id)).toEqual({ ok: true })
    expect((await all()).map(strip)).toEqual(original)
    expect(await totals()).toEqual({ spent: 1000, income: 5000, invested: 0 })
  })
})

describe('limits and awkward payments', () => {
  test('a payment is never used beyond its amount, even by two links at once', async () => {
    const lent = await pay(1000, 3)
    const one = await record()
    const two = await record({ title: 'Hand-over C' })
    const results = await Promise.all([
      addLeg(one, { role: 'LENT', transactionId: lent.id, principal: 700 }),
      addLeg(two, { role: 'LENT', transactionId: lent.id, principal: 700 }),
    ])
    expect(results.map(r => r.reason || 'ok').sort()).toEqual(['ok', 'too_big'])
    expect(await linkableAmount(lent.id)).toBe(300)
    expect(await addLeg(two, { role: 'LENT', transactionId: lent.id, principal: 200, extra: 101 })).toEqual({ ok: false, reason: 'too_big' })
    expect(await addLeg(two, { role: 'LENT', transactionId: lent.id, principal: -1, extra: 5 })).toEqual({ ok: false, reason: 'amount' })
  })

  test('foreign money, wrong direction and cash withdrawals cannot be linked', async () => {
    const foreign = await pay(50, 3, { currency: 'USD' })
    const withdrawal = await pay(500, 3, { to_account_id: 'pocket', transfer: 'USER' })
    const debit = await pay(100, 3)
    const id = await record()
    expect((await addLeg(id, { role: 'LENT', transactionId: foreign.id, principal: 50 })).reason).toBe('foreign')
    expect((await addLeg(id, { role: 'LENT', transactionId: withdrawal.id, principal: 500 })).reason).toBe('cash_move')
    expect((await addLeg(id, { role: 'RETURNED', transactionId: debit.id, principal: 100 })).reason).toBe('direction')
  })

  test('split share is the limit, and a split cannot eat the linked part', async () => {
    const bill = await pay(900, 3)
    await setSplits(bill, [{ person: 'Person C', amount: 600 }])
    const id = await record()
    expect((await addLeg(id, { role: 'LENT', transactionId: bill.id, principal: 301 })).reason).toBe('too_big')
    await leg(id, { role: 'LENT', transactionId: bill.id, principal: 200 })
    expect((await totals()).spent).toBe(100)
    expect(await setSplits(bill, [{ person: 'Person C', amount: 750 }])).toBe(false)
  })

  test('deleting and restoring a linked payment', async () => {
    const lent = await pay(1000, 3)
    const back = await pay(1050, 5, { type: 'CREDIT' })
    const id = await record()
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 1000 })
    await leg(id, { role: 'RETURNED', transactionId: back.id, principal: 1000, extra: 50 })
    expect((await totals()).income).toBe(50)
    await softDeleteTransaction(back)
    await syncPass()
    expect(await summaryOf(id)).toMatchObject({ closed: false, personOwes: 1000, problems: [{ problem: 'deleted' }] })
    expect(await totals()).toMatchObject({ spent: 0, income: 0 })
    await restoreTransaction(back)
    expect(await totals()).toMatchObject({ spent: 0, income: 0 }) // still held, even before the sync
    await syncPass()
    expect(await totals()).toMatchObject({ spent: 0, income: 50 })
    // An edit that makes the payment too small releases the whole leg and says so.
    await updateTransaction(back, { amount: 500 })
    await syncPass()
    expect((await summaryOf(id)).problems).toMatchObject([{ problem: 'too_big' }])
    expect((await totals()).income).toBe(500)
  })

  test('a hidden second message stands for the kept payment, and unmerging goes back', async () => {
    const first = await pay(800, 3)
    const second = await pay(800, 3)
    const id = await record()
    await leg(id, { role: 'LENT', transactionId: second.id, principal: 800 })
    await mergeDuplicate(second.id, first.id)
    await syncPass()
    expect((await totals()).spent).toBe(0)
    expect((await summaryOf(id)).lent).toBe(800)
    await unmergeDuplicate(second.id)
    await syncPass()
    expect((await totals()).spent).toBe(800)
    expect((await all()).find(t => t.id === first.id).pass_amount || null).toBeNull()
  })
})

describe('hand entries', () => {
  test('a matching real payment is offered, and replacing it counts the money once', async () => {
    const bank = await account(0)
    const id = await record()
    const hand = await leg(id, { role: 'RETURNED', principal: 500, extra: 20, timestamp: at(8), accountId: bank.id })
    expect(firstCapturedDay(await liveRows(), at(20))).toBeNull()
    expect(await listHandMatches()).toEqual([])
    const sms = await pay(520, 9, { type: 'CREDIT', account_id: bank.id })
    await syncPass()
    expect((await listHandMatches()).map(m => [m.legId, m.t.id])).toEqual([[hand, sms.id]])
    expect((await totals()).income).toBe(520) // nothing is linked until the user says so
    expect(await replaceHandLeg(hand, sms.id)).toEqual({ ok: true })
    expect((await totals()).income).toBe(0)
    expect(accountBalance(toPlain(bank), await liveRows())).toBe(520)
    expect((await all()).filter(t => t.source === 'PASS_HAND')).toHaveLength(0)
  })

  test('"not the same" is remembered, and removing a hand entry undoes its balance move', async () => {
    const bank = await account(0)
    const id = await record()
    const hand = await leg(id, { role: 'LENT', principal: 300, timestamp: at(8), accountId: bank.id })
    const other = await pay(300, 8)
    await rejectHandMatch(hand, other.id)
    expect(await listHandMatches()).toEqual([])
    expect(accountBalance(toPlain(bank), await liveRows())).toBe(-300)
    await removeLeg(hand)
    expect(accountBalance(toPlain(bank), await liveRows())).toBe(0)
    expect((await totals()).spent).toBe(300)
  })

  test('suggestions only suggest', async () => {
    const lent = await pay(1000, 3)
    const id = await record()
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 1000 })
    const back = await pay(1000, 6, { type: 'CREDIT' })
    expect((await listLegSuggestions(id, 'RETURNED'))[0]).toMatchObject({ t: { id: back.id }, reasons: ['amount', 'name'] })
    await syncPass()
    expect((await totals()).income).toBe(1000)
  })
})

describe('write off, held money and the questions', () => {
  test('write off counts as spending, is reversible and keeps the lender debt', async () => {
    const id = await record()
    await leg(id, { role: 'BORROWED', principal: 1000, timestamp: at(2) })
    await leg(id, { role: 'LENT', principal: 1000, timestamp: at(3) })
    await leg(id, { role: 'RETURNED', principal: 600, timestamp: at(4) })
    expect(await writeOff(id, at(15))).toEqual({ ok: true })
    expect(await summaryOf(id)).toMatchObject({ writtenOff: 400, personOwes: 0, youOwe: 1000, held: 1000, closed: false })
    expect((await totals()).spent).toBe(400)
    expect((await writeOff(id)).reason).toBe('already_written_off')
    expect(await undoWriteOff(id)).toEqual({ ok: true })
    expect(await summaryOf(id)).toMatchObject({ writtenOff: 0, personOwes: 400, held: 600 })
    expect((await totals()).spent).toBe(0)
  })

  test('money that comes back after a write off lowers the write off', async () => {
    const id = await record()
    await leg(id, { role: 'LENT', principal: 1000, timestamp: at(3) })
    await writeOff(id, at(10))
    expect((await totals()).spent).toBe(1000)
    await leg(id, { role: 'RETURNED', principal: 250, timestamp: at(12) })
    expect(await summaryOf(id)).toMatchObject({ writtenOff: 750, closed: true })
    expect((await totals()).spent).toBe(750)
  })

  test('asks whether the money came back', async () => {
    const id = await record()
    await leg(id, { role: 'BORROWED', principal: 900, timestamp: at(2) })
    await leg(id, { role: 'LENT', principal: 900, timestamp: at(3) })
    expect((await summaryOf(id)).askReturned).toBe(false)
    await leg(id, { role: 'REPAID', principal: 900, timestamp: at(9) })
    expect((await summaryOf(id)).askReturned).toBe(true)
    expect(passTotals((await fetchPass()).summaries)).toEqual({ openCount: 1, personOwes: 900, youOwe: 0, held: 0 })
  })

  test('a tracked card that already shows the debt is not taken off twice', async () => {
    const lender = await card()
    await pay(3000, 3, { card_id: lender.id })
    const id = await record({ lender_card_id: lender.id })
    await leg(id, { role: 'BORROWED', principal: 5000, timestamp: at(3) })
    const txs = await liveRows()
    const due = cardDue(toPlain(lender), txs)
    const input = { accounts: [], cards: [toPlain(lender)], txs }
    const summaries = (await fetchPass()).summaries
    // Dues show 3000 of the 5000 held: only the other 2000 is taken off again.
    expect(netWorth({ ...input, passing: summaries })).toMatchObject({ dues: 3000, heldForLender: 5000, heldDeducted: 2000, total: -5000 })
    const other = summaries.map(s => ({ ...s, record: { ...s.record, in_card_dues: false } }))
    expect(netWorth({ ...input, passing: other }).total).toBe(-8000)
    expect(heldDeduction([...summaries, ...summaries], [{ id: lender.id, outstanding: due.outstanding }]).deducted).toBe(7000)
    expect(cardDue(toPlain(lender), await liveRows())).toEqual(due)
  })

  test('dates: due soon and reminders stop when that side is settled', async () => {
    const id = await record({ return_date: at(12), repay_date: at(28) })
    await leg(id, { role: 'BORROWED', principal: 100, timestamp: at(2) })
    await leg(id, { role: 'LENT', principal: 100, timestamp: at(2) })
    const now = at(10)
    let { summaries } = await fetchPass()
    expect(dueSoon(summaries, now)).toMatchObject([{ side: 'return', days: 2, amount: 100 }])
    expect(passReminders(summaries, now).map(r => r.id)).toEqual([`pass_return_${id}`, `pass_repay_${id}`])
    await leg(id, { role: 'RETURNED', principal: 100, timestamp: at(10) })
    summaries = (await fetchPass()).summaries
    expect(passReminders(summaries, now).map(r => r.id)).toEqual([`pass_repay_${id}`])
    await leg(id, { role: 'REPAID', principal: 100, timestamp: at(11) })
    expect(passReminders((await fetchPass()).summaries, now)).toEqual([])
  })
})

describe('other money logic', () => {
  const row = (amount, day, extra = {}) => ({
    id: `x${day}-${amount}`, amount, type: 'DEBIT', merchant: 'Monthly Co', source: 'SMS', timestamp: at(day), is_deleted: false, ...extra,
  })

  test('investments, refunds, salary, subscriptions and unusual spend', () => {
    const invest = row(1000, 3, { kind: 'INVEST', pass_amount: 400 })
    expect(investedTotal([invest], START, END)).toBe(600)
    const buy = row(1000, 3, { pass_amount: 1000 })
    const refund = row(1000, 5, { id: 'r', type: 'REFUND', linked_transaction_id: buy.id })
    expect(aggregateSpend([row(80, 2, { merchant: 'Cafe' }), buy, refund], START, END).total).toBe(80)

    const source = { key: 'employerco' }
    const salary = row(50000, 1, { type: 'CREDIT', merchant: 'Employer Co', raw_text: 'salary credit' })
    expect(isSalaryCredit(salary, source)).toBe(true)
    expect(isSalaryCredit({ ...salary, pass_amount: 50000 }, source)).toBe(false)
    expect(detectSalary([{ ...salary, pass_amount: 50000 }], at(5))).toBeNull()
    const plan = safeToSpend({ txs: [{ ...salary, pass_amount: 10000 }], salarySource: source, now: at(5) })
    expect(plan.inputs.basisAmount).toBe(40000)

    const monthly = [row(500, 1, { timestamp: new Date(2026, 8, 1).getTime() }), row(500, 1)]
    expect(detectSubscriptions(monthly, { now: at(5) })).toHaveLength(1)
    expect(detectSubscriptions(monthly.map(t => ({ ...t, pass_amount: 500 })), { now: at(5) })).toEqual([])

    const history = [1, 2, 3].map(d => row(100, d))
    expect(detectAnomalies(row(5000, 20), history)).toHaveLength(1)
    expect(detectAnomalies(row(5000, 20, { pass_amount: 4000 }), history)).toEqual([])
  })
})

describe('backup and wipe', () => {
  test('records survive a backup; an older backup restores without them; wipe erases them', async () => {
    const lent = await pay(1000, 3)
    const id = await record()
    await leg(id, { role: 'LENT', transactionId: lent.id, principal: 1000 })
    const backup = JSON.parse(JSON.stringify(await buildBackupObject()))

    await wipeAllData()
    expect((await fetchPass()).records).toEqual([])
    expect((await fetchPass()).legs).toEqual([])

    await restoreBackupObject(backup)
    expect((await summaryOf(id)).lent).toBe(1000)
    expect((await totals()).spent).toBe(0)
    expect(await syncPass()).toBe(0)

    const old = JSON.parse(JSON.stringify(backup))
    delete old.tables.pass_records
    delete old.tables.pass_legs
    old.tables.transactions.forEach(t => { delete t.pass_amount })
    await restoreBackupObject(old)
    expect((await fetchPass()).records).toEqual([])
    expect((await totals()).spent).toBe(1000)
  })
})
