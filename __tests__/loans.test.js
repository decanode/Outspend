// N19 loans, "Loan received", N20 subscription states, and the v8 -> v9 upgrade.
jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))

import { Database, appSchema } from '@nozbe/watermelondb'
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs'
import schema from '../src/db/schema'
import migrations from '../src/db/migrations'
import Transaction from '../src/db/models/Transaction'
import Account from '../src/db/models/Account'
import Subscription from '../src/db/models/Subscription'
import { database } from '../src/db'
import { col, toPlain } from '../src/data/util'
import { createLoan, linkLoanPayment, deleteLoan, fetchLoans, fetchLoanPayments } from '../src/data/loans'
import { createSubscription, cancelPlan, resumePlan } from '../src/data/subscriptions'
import { createRecord, addLeg } from '../src/data/pass'
import { buildBackupObject, restoreBackupObject } from '../src/services/Backup'
import { wipeAllData } from '../src/data/transactions'
import { KIND, effectiveKind, kindsFor, choosableKinds } from '../src/services/MoneyKind'
import { aggregateSpend, incomeTotal, investedTotal, accountBalance } from '../src/services/Analytics'
import { isSalaryCredit } from '../src/services/PayCycle'
import { linkProblem } from '../src/services/PassThrough'
import { rowSubtitle } from '../src/services/ActivityView'
import { loansSummary, loanPaymentProblem, suggestLoanPayments, partsProblem, totalText } from '../src/services/Loans'
import { chargedAgain, stillUsing, planReminders } from '../src/services/PlanState'
import { billsForPeriod } from '../src/services/BillMatch'
import { detectSubscriptions } from '../src/services/SubscriptionDetector'
import { everyMonthView } from '../src/services/RecurringView'

const DAY = 86400000
const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime()
const NOW = at(2026, 11, 28)
const tx = (id, extra) => ({ id, amount: 1000, merchant: 'Example Finance', type: 'DEBIT', timestamp: at(2026, 11, 5), is_deleted: false, ...extra })

describe('Loan received', () => {
  const credit = tx('c', { type: 'CREDIT', amount: 50000, kind: KIND.LOAN_IN, account_id: 'a' })
  const range = [at(2026, 11, 1), at(2026, 12, 1)]

  test('is neither income nor spending nor invested, and the balance still moves', () => {
    expect(effectiveKind(credit)).toBe(KIND.LOAN_IN)
    expect(incomeTotal([credit], ...range)).toBe(0)
    expect(aggregateSpend([credit], ...range).total).toBe(0)
    expect(investedTotal([credit], ...range)).toBe(0)
    expect(accountBalance({ id: 'a', balance: 100, last_reconciled_at: 0 }, [credit])).toBe(50100)
    expect(isSalaryCredit(credit, { key: 'examplefinance', merchant: 'Example Finance' })).toBe(false)
    expect(rowSubtitle(credit)).toContain('Loan received, not income')
  })

  test('only on money received that is not on a card, in cash reversal or passing through', () => {
    expect(kindsFor(credit)).toContain(KIND.LOAN_IN)
    expect(kindsFor(tx('d'))).not.toContain(KIND.LOAN_IN)
    expect(kindsFor({ ...credit, card_id: 'k' })).not.toContain(KIND.LOAN_IN)
    expect(effectiveKind({ ...credit, card_id: 'k' })).toBe(KIND.TRANSFER) // money on a card is never income
    expect(kindsFor({ ...credit, to_account_id: 'p' })).not.toContain(KIND.LOAN_IN)
    expect(choosableKinds({ ...credit, pass_amount: 10 })).not.toContain(KIND.LOAN_IN)
    expect(choosableKinds({ ...credit, source: 'PASS' })).toEqual([])
    expect(linkProblem(credit, 'BORROWED')).toBe('loan_received')
  })
})

describe('what is still owed', () => {
  const loan = { id: 'L', lender: 'Example Finance', owed_amount: 100000, owed_at: at(2026, 10, 1) }
  const pay = (id, transaction_id, parts = {}) => ({ id, loan_id: 'L', transaction_id, principal: null, interest: null, fee: null, ...parts })
  const view = (l, payments, txs, cards) => loansSummary({ loans: [l], payments, txs, cards })

  test('not known without a statement figure, whatever was borrowed or paid', () => {
    const s = view({ ...loan, owed_amount: null, owed_at: null, borrowed: 5000 }, [pay('p', 't', { principal: 500 })], [tx('t')])
    expect(s.views[0].owed).toEqual({ amount: null, state: 'unknown' })
    expect(totalText(s)).toBe('Still owed: not known')
  })

  test('an EMI with no stated split takes nothing off and is estimated', () => {
    const v = view(loan, [pay('p', 't')], [tx('t')]).views[0]
    expect(v.owed).toEqual({ amount: 100000, state: 'estimated' })
    expect(v.principalPaid).toBeNull()
    expect(v.interestPaid).toBeNull()
  })

  test('only stated principal paid after the statement date comes off', () => {
    const txs = [tx('t'), tx('old', { timestamp: at(2026, 9, 5) })]
    const v = view(loan, [pay('p', 't', { principal: 700, interest: 300 }), pay('q', 'old', { principal: 900 })], txs).views[0]
    expect(v.owed).toEqual({ amount: 99300, state: 'reduced' })
    expect(v.interestPaid).toBe(300)
    expect(view(loan, [pay('p', 't', { interest: 1000 })], txs).views[0].owed).toEqual({ amount: 100000, state: 'statement' })
    const sameDay = view(loan, [pay('p', 's', { principal: 500 })], [tx('s', { timestamp: loan.owed_at })]).views[0]
    expect(sameDay.owed).toEqual({ amount: 100000, state: 'estimated' })
  })

  test('deleted, passing and repeated links count nothing', () => {
    for (const extra of [{ is_deleted: true }, { pass_amount: 100 }, { kind: KIND.TRANSFER }]) {
      const v = view(loan, [pay('p', 't', { principal: 500 })], [tx('t', extra)]).views[0]
      expect(v.owed.amount).toBe(100000)
      expect(v.paid).toBe(0)
    }
    const twice = view(loan, [pay('p', 't', { principal: 500 }), pay('q', 't', { principal: 500 })], [tx('t')]).views[0]
    expect(twice.owed.amount).toBe(99500)
  })

  test('a debt inside a card due, or a closed loan, stays out of the total', () => {
    const cards = [{ id: 'k', name: 'Example card' }]
    const inCard = view({ ...loan, card_id: 'k' }, [], [], cards)
    expect(inCard).toMatchObject({ total: null, inCard: 1 })
    expect(view({ ...loan, card_id: 'k', in_card_dues: false }, [], [], cards).total).toBe(100000)
    expect(view({ ...loan, card_id: 'gone' }, [], [], cards).total).toBe(100000)
    expect(view({ ...loan, closed_at: NOW }, [], [], cards).total).toBeNull()
  })

  test('eligibility, parts and suggestions', () => {
    expect(loanPaymentProblem(tx('t'))).toBeNull()
    expect(loanPaymentProblem(tx('t', { type: 'CREDIT' }))).toBe('direction')
    expect(loanPaymentProblem(tx('t', { raw_text: 'payment received towards your credit card' }))).toBeTruthy()
    expect(partsProblem({ principal: 800, interest: 300 }, 1000)).toBe('parts')
    expect(partsProblem({ principal: -1 }, 1000)).toBe('amount')
    const txs = [tx('t'), tx('other', { merchant: 'Corner Shop' })]
    expect(suggestLoanPayments(loan, { txs, payments: [], now: NOW }).map(t => t.id)).toEqual(['t'])
    expect(suggestLoanPayments(loan, { txs, payments: [pay('p', 't')], now: NOW })).toEqual([])
  })
})

describe('subscriptions (N20)', () => {
  const sub = { id: 's', name: 'Example Stream', merchant: 'Example Stream', amount: 200, billing_cycle: 'MONTHLY', next_billing_date: at(2026, 12, 3), is_active: true }
  const charge = (id, m) => tx(id, { merchant: 'Example Stream', amount: 200, timestamp: at(2026, m, 3) })
  const cancelled = { ...sub, is_active: false, cancelled_at: at(2026, 10, 10) }
  const period = { start: at(2026, 11, 1), end: at(2026, 12, 15) }

  test('cancelled: nothing set aside, kept out of costs, not suggested again, a new charge is shown', () => {
    const txs = [charge('a', 9), charge('b', 10), charge('c', 11)]
    expect(billsForPeriod([cancelled], txs.slice(0, 2), period, NOW).reserved).toBe(0)
    expect(detectSubscriptions(txs, { existing: [cancelled], now: NOW })).toEqual([])
    const charged = chargedAgain([cancelled], txs)
    expect(charged.s).toEqual({ at: at(2026, 11, 3), amount: 200, count: 1 })
    const view = everyMonthView({ subs: [cancelled], charged, now: NOW })
    expect(view.total).toBe(0)
    expect(view.empty).toBe(false)
    expect(view.cancelled[0]).toMatchObject({ chargedAgain: true })
    expect(chargedAgain([cancelled], txs.slice(0, 2))).toEqual({})
    // The charge belongs to an active item that fits it as well.
    expect(chargedAgain([cancelled, { ...sub, id: 'new' }], txs)).toEqual({})
  })

  test('"Still using it?" is for old subscriptions only, and rare', () => {
    const txs = [4, 5, 6, 7, 8, 9, 10, 11].map(m => charge(`m${m}`, m))
    expect(stillUsing([sub], txs, { s: 'SUB' }, NOW).id).toBe('s')
    expect(stillUsing([sub], txs, { s: 'EMI' }, NOW)).toBeNull()
    expect(stillUsing([sub], txs.slice(-3), { s: 'SUB' }, NOW)).toBeNull()
    expect(stillUsing([{ ...sub, checked_at: NOW - 100 * DAY }], txs, { s: 'SUB' }, NOW)).toBeNull()
    expect(stillUsing([sub, { ...sub, id: 'x', checked_at: NOW - DAY }], txs, { s: 'SUB', x: 'SUB' }, NOW)).toBeNull()
    expect(stillUsing([cancelled], txs, { s: 'SUB' }, NOW)).toBeNull()
  })

  test('trial and loan reminders', () => {
    const trial = { ...sub, trial_end: at(2026, 12, 10) }
    const loan = { id: 'L', lender: 'Example Finance', due_day: 10, remind: true }
    expect(planReminders([trial], [loan], NOW).map(r => r.id)).toEqual(['trial-s', 'loan-L'])
    expect(planReminders([{ ...trial, is_active: false }], [{ ...loan, closed_at: NOW }], NOW)).toEqual([])
    // The tracked EMI already reminds.
    expect(planReminders([sub], [{ ...loan, subscription_id: 's' }], NOW)).toEqual([])
    // Too late for this month's reminder: the next month's is scheduled.
    const [next] = planReminders([], [{ ...loan, due_day: 29 }], NOW)
    expect(new Date(next.at).getMonth()).toBe(11)
  })
})

describe('data', () => {
  const addTx = (id, extra) => database.write(() => col('transactions').create(r => {
    r._raw.id = id
    for (const [k, v] of Object.entries({ amount: 1000, merchant: 'Example Finance', type: 'DEBIT', timestamp: NOW - DAY, source: 'MANUAL', needs_review: false, is_deleted: false, ...extra })) r._setRaw(k, v)
  }))
  beforeEach(() => database.write(() => database.unsafeResetDatabase()))

  test('a payment is in one loan or one passing record, and linking changes no transaction', async () => {
    await addTx('t1')
    await addTx('t2')
    const before = (await col('transactions').query().fetch()).map(toPlain)
    const loan = await createLoan({ lender: 'Example Finance' })
    const other = await createLoan({ lender: 'Second Lender' })
    expect(await linkLoanPayment(loan.id, 't1')).toMatchObject({ ok: true })
    expect((await fetchLoanPayments())[0].principal).toBeNull()
    expect(await linkLoanPayment(other.id, 't1')).toEqual({ ok: false, reason: 'linked' })
    expect((await col('transactions').query().fetch()).map(toPlain)).toEqual(before)
    const record = await createRecord({ title: 'Example' })
    expect(await addLeg(record.id, { role: 'LENT', transactionId: 't1', principal: 1000 })).toEqual({ ok: false, reason: 'loan_payment' })
    expect(await addLeg(record.id, { role: 'LENT', transactionId: 't2', principal: 400 })).toMatchObject({ ok: true })
    expect(await linkLoanPayment(loan.id, 't2')).toEqual({ ok: false, reason: 'passing' })
    await deleteLoan(loan.id)
    expect(await fetchLoanPayments()).toEqual([])
    expect((await col('transactions').query().fetch())).toHaveLength(2)
  })

  test('cancel and resume keep the row', async () => {
    const sub = await createSubscription({ name: 'Example Stream', amount: 200, billing_cycle: 'MONTHLY', next_billing_date: at(2026, 9, 3) })
    await cancelPlan(sub, NOW)
    expect(toPlain(sub)).toMatchObject({ is_active: false, cancelled_at: NOW })
    await resumePlan(sub, NOW)
    expect(toPlain(sub)).toMatchObject({ is_active: true, cancelled_at: null, next_billing_date: at(2026, 12, 3) })
  })

  test('backup keeps loans; an older backup still restores; delete all removes them', async () => {
    await addTx('t1')
    const loan = await createLoan({ lender: 'Example Finance', owed_amount: 5000, owed_at: NOW })
    await linkLoanPayment(loan.id, 't1', { principal: 100 })
    const backup = JSON.parse(JSON.stringify(await buildBackupObject()))
    await deleteLoan(loan.id)
    await restoreBackupObject(backup)
    expect((await fetchLoans())[0]).toMatchObject({ lender: 'Example Finance', owed_amount: 5000 })
    expect((await fetchLoanPayments())[0]).toMatchObject({ transaction_id: 't1', principal: 100 })

    const old = JSON.parse(JSON.stringify(backup))
    delete old.tables.loans
    delete old.tables.loan_payments
    old.tables.subscriptions = [{ id: 's1', name: 'Old', amount: 5, billing_cycle: 'MONTHLY', next_billing_date: NOW, is_active: true }]
    await restoreBackupObject(old)
    expect(await fetchLoans()).toEqual([])
    expect(toPlain((await col('subscriptions').query().fetch())[0]).cancelled_at ?? null).toBeNull()
    expect(await col('transactions').query().fetchCount()).toBe(1)

    await restoreBackupObject(backup)
    await wipeAllData()
    expect(await fetchLoans()).toEqual([])
    expect(await fetchLoanPayments()).toEqual([])
  })
})

test('upgrading a v8 database keeps every row, total and balance', async () => {
  // v8 = the present schema without what v9 added.
  const added = { subscriptions: ['cancelled_at', 'trial_end', 'checked_at'] }
  const tables = Object.values(schema.tables).filter(t => !['loans', 'loan_payments'].includes(t.name))
    .map(t => {
      const columnArray = t.columnArray.filter(c => !(added[t.name] || []).includes(c.name))
      return { ...t, columnArray, columns: Object.fromEntries(columnArray.map(c => [c.name, c])) }
    })
  const options = { useWebWorker: false, useIncrementalIndexedDB: false }
  const before = new LokiJSAdapter({
    ...options,
    schema: appSchema({ version: 8, tables }),
    migrations: { ...migrations, sortedMigrations: migrations.sortedMigrations.filter(m => m.toVersion <= 8), maxVersion: 8 },
    dbName: 'upgrade9',
  })
  const models = [Transaction, Account, Subscription]
  const old = new Database({ adapter: before, modelClasses: models })
  const rows = [
    ['transactions', { id: 't1', amount: 900, merchant: 'Shop', type: 'DEBIT', timestamp: at(2026, 11, 2), source: 'SMS', needs_review: false, is_deleted: false, account_id: 'a1', my_share: 600 }],
    ['transactions', { id: 't2', amount: 5000, merchant: 'Employer', type: 'CREDIT', timestamp: at(2026, 11, 1), source: 'SMS', needs_review: false, is_deleted: false, account_id: 'a1' }],
    ['accounts', { id: 'a1', name: 'Bank', type: 'SAVINGS', balance: 100, last_reconciled_at: 0 }],
    ['subscriptions', { id: 's1', name: 'Stream', amount: 200, billing_cycle: 'MONTHLY', next_billing_date: NOW, is_active: true }],
  ]
  await old.write(async () => {
    for (const [table, row] of rows) {
      await old.collections.get(table).create(r => {
        r._raw.id = row.id
        for (const [k, v] of Object.entries(row)) if (k !== 'id') r._setRaw(k, v)
      })
    }
  })
  const figures = async (db) => {
    const txs = await Promise.all(['t1', 't2'].map(id => db.collections.get('transactions').find(id)))
    const plain = txs.map(t => ({ id: t.id, amount: t.amount, type: t.type, timestamp: t.timestamp, merchant: t.merchant, is_deleted: t.is_deleted, account_id: t.account_id, my_share: t.my_share, kind: t.kind }))
    const account = await db.collections.get('accounts').find('a1')
    return [aggregateSpend(plain, 0, NOW).total, incomeTotal(plain, 0, NOW), accountBalance({ id: 'a1', balance: account.balance, last_reconciled_at: account.last_reconciled_at }, plain)]
  }
  const was = await figures(old)
  // The balance moves by the whole payment; spending counts only your share.
  expect(was).toEqual([600, 5000, 4200])

  const upgraded = new Database({ adapter: await before.testClone({ schema, migrations }), modelClasses: models })
  expect(await figures(upgraded)).toEqual(was)
  const sub = await upgraded.collections.get('subscriptions').find('s1')
  expect(sub).toMatchObject({ name: 'Stream', amount: 200, is_active: true })
  expect(sub.cancelled_at ?? null).toBeNull()
  await upgraded.write(() => sub.update(s => { s.cancelled_at = NOW }))
  expect(sub.cancelled_at).toBe(NOW)
})
