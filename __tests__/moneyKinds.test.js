// T13: money kinds (N11), categories (N12), payee usual kind, and the v5 -> v6 upgrade.
import { Database, appSchema, tableSchema } from '@nozbe/watermelondb'
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs'
import schema from '../src/db/schema'
import migrations from '../src/db/migrations'
import { database } from '../src/db'
import { setRegion } from '../src/regions'
import { KIND, effectiveKind, kindsFor } from '../src/services/MoneyKind'
import { aggregateSpend, incomeTotal, investedTotal, loanTotal, spendEntries, accountBalance } from '../src/services/Analytics'
import { planIngest } from '../src/services/IngestPlanner'
import { budgetStatus } from '../src/services/Budgets'
import { safeToSpend } from '../src/services/SafeToSpend'
import { buildBackupObject, restoreBackupObject } from '../src/services/Backup'
import {
  CATEGORY_ID, FOOD_SUB, categoryValue, categoryId, categoryLabel, subOf, pickerCategories, allCategories, categoryNameError,
} from '../src/constants/categories'
import { addCategory, renameCategory, setCategoryHidden, deleteCategory, categoryUsage } from '../src/data/categories'
import { setKind, setPayeeUsual } from '../src/data/kinds'
import { createRule, updateRule, fetchRules } from '../src/data/rules'
import { createTransaction, previewRule, wipeAllData } from '../src/data/transactions'
import { setTransferFlag } from '../src/data/transfers'
const Transaction = require('../src/db/models/Transaction').default
const MerchantRule = require('../src/db/models/MerchantRule').default

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/Settings', () => {
  let state = {}
  return { getSettings: async () => state, updateSettings: async (p) => { state = { ...state, ...p }; return state } }
})

setRegion('IN')

const at = (day) => new Date(2026, 9, day, 12).getTime()
const START = at(1) - 86400000
const END = at(31)
let n = 0
const row = (amount, extra = {}) => ({
  id: `r${++n}`, amount, type: 'DEBIT', merchant: 'Shop', category: 'Shopping', source: 'MANUAL',
  timestamp: at(5), is_deleted: false, needs_review: false, ...extra,
})
const totals = (txs) => ({
  spent: aggregateSpend(txs, START, END).total,
  income: incomeTotal(txs, START, END),
  invested: investedTotal(txs, START, END),
  loan: loanTotal(txs, START, END),
})

describe('upgrade from v5', () => {
  const V6 = { transactions: ['kind', 'kind_source', 'category_sub'], merchant_rules: ['kind', 'category_sub'] }
  const schemaV5 = appSchema({
    version: 5,
    tables: Object.values(schema.tables).filter(t => t.name !== 'categories').map(t =>
      tableSchema({ name: t.name, columns: t.columnArray.filter(c => !(V6[t.name] || []).includes(c.name)) })),
  })

  const history = [
    row(1000, { id: 'a', category: 'Food & Dining' }),
    row(600, { id: 'b', my_share: 200 }),
    row(300, { id: 'c', type: 'REFUND', linked_transaction_id: 'b' }),
    row(5000, { id: 'd', transfer: 'AUTO' }),
    row(2000, { id: 'e', transfer: 'USER', to_account_id: 'cash' }),
    row(700, { id: 'f', transfer: 'NOT', category: 'Bills & Utilities' }),
    row(50000, { id: 'g', type: 'CREDIT', category: null }),
    row(900, { id: 'h', type: 'CREDIT', card_id: 'card' }),
    row(4000, { id: 'i', type: 'CREDIT', transfer: 'AUTO' }),
    row(80, { id: 'j', currency: 'USD' }),
    row(999, { id: 'k', is_deleted: true }),
  ]

  test('old rows keep identical spend and income totals and every value', async () => {
    const options = { useWebWorker: false, useIncrementalIndexedDB: false }
    const before = new LokiJSAdapter({
      ...options, schema: schemaV5, dbName: 'v5',
      migrations: { ...migrations, sortedMigrations: migrations.sortedMigrations.filter(m => m.toVersion <= 5), maxVersion: 5 },
    })
    const old = new Database({ adapter: before, modelClasses: [Transaction, MerchantRule] })
    await old.write(async () => {
      for (const t of history) {
        await old.collections.get('transactions').create(r => {
          r._raw.id = t.id
          for (const [k, v] of Object.entries(t)) if (k !== 'id') r._setRaw(k, v)
        })
      }
      await old.collections.get('merchant_rules').create(r => { r._raw.id = 'rule'; r._setRaw('pattern', 'shop'); r._setRaw('mapped_merchant', 'Shop') })
    })
    const upgraded = new Database({ adapter: await before.testClone({ schema, migrations }), modelClasses: [Transaction, MerchantRule] })
    const models = await upgraded.collections.get('transactions').query().fetch()
    const rows = models.map(m => ({ ...m._raw }))
    expect(rows).toHaveLength(history.length)
    for (const t of history) {
      const found = rows.find(r => r.id === t.id)
      for (const [k, v] of Object.entries(t)) expect(found[k]).toBe(v)
      for (const k of V6.transactions) expect(found[k] ?? null).toBeNull()
    }
    // What the v5 rules gave: 1000 + 200 - 100 + 700 spent; one bank credit of income.
    for (const set of [history, rows]) expect(totals(set)).toEqual({ spent: 1800, income: 50000, invested: 0, loan: 0 })
    const rule = await upgraded.collections.get('merchant_rules').find('rule')
    expect(rule.kind ?? null).toBeNull()
  })
})

describe('effective kind and totals', () => {
  test('old values decide when nothing was chosen', () => {
    expect(effectiveKind(row(1))).toBe(KIND.SPEND)
    expect(effectiveKind(row(1, { type: 'CREDIT' }))).toBe(KIND.INCOME)
    expect(effectiveKind(row(1, { type: 'REFUND' }))).toBe(KIND.REFUND)
    expect(effectiveKind(row(1, { transfer: 'AUTO' }))).toBe(KIND.TRANSFER)
    expect(effectiveKind(row(1, { transfer: 'USER', to_account_id: 'c' }))).toBe(KIND.CASH)
    expect(effectiveKind(row(1, { kind: KIND.PASS }))).toBe(KIND.SPEND) // reserved
    expect(effectiveKind(row(1, { type: 'CREDIT', kind: KIND.LOAN }))).toBe(KIND.INCOME) // does not fit
  })

  test('invested is not spending; a reversed investment comes off; money back is not income', () => {
    const sip = row(5000, { id: 'sip', kind: KIND.INVEST })
    const txs = [
      sip,
      row(1000, { type: 'REFUND', linked_transaction_id: 'sip' }),
      row(7000, { type: 'CREDIT', kind: KIND.INVEST }),
      row(100),
    ]
    expect(totals(txs)).toEqual({ spent: 100, income: 0, invested: 4000, loan: 0 })
  })

  test('loan payments are inside spending once', () => {
    const txs = [row(3000, { kind: KIND.LOAN }), row(500)]
    expect(totals(txs)).toMatchObject({ spent: 3500, loan: 3000 })
    expect(spendEntries(txs, START, END)).toHaveLength(2)
  })

  test('a card bill payment can never be a loan payment', () => {
    const bill = row(900, { raw_text: 'Payment of Rs 900 towards your credit card', transfer: 'AUTO', kind: KIND.LOAN })
    expect(kindsFor(bill)).not.toContain(KIND.LOAN)
    expect(totals([bill])).toMatchObject({ spent: 0, loan: 0 })
  })

  test('a credit chosen as money back reduces spending; a refund chosen as income is income', () => {
    expect(totals([row(500), row(200, { type: 'CREDIT', kind: KIND.REFUND })])).toMatchObject({ spent: 300, income: 0 })
    expect(totals([row(500), row(200, { type: 'REFUND', kind: KIND.INCOME })])).toMatchObject({ spent: 500, income: 200 })
  })

  test('a withdrawal chosen as something else no longer fills the cash pocket', () => {
    const cash = { id: 'cash', balance: 0, last_reconciled_at: 0 }
    const move = row(2000, { transfer: 'AUTO', to_account_id: 'cash' })
    expect(accountBalance(cash, [move])).toBe(2000)
    expect(accountBalance(cash, [{ ...move, kind: KIND.TRANSFER }])).toBe(0)
  })

  test('invested money is taken off a salary, not off a budget', () => {
    const now = at(20)
    const salary = row(10000, { type: 'CREDIT', merchant: 'Employer Ltd', timestamp: at(1) })
    const txs = [salary, row(2000, { kind: KIND.INVEST, timestamp: at(5) })]
    const source = { key: 'employerltd', merchant: 'Employer Ltd' }
    const bySalary = safeToSpend({ txs, salarySource: source, now })
    expect(bySalary).toMatchObject({ spent: 0, left: 8000 })
    expect(bySalary.inputs.invested).toBe(2000)
    expect(safeToSpend({ txs, budgets: [{ id: 'b', category: 'ALL', amount: 6000 }], now }).left).toBe(6000)
  })
})

describe('categories', () => {
  test('ids and stored values follow N12; old names are the stored values of their groups', () => {
    expect(Object.values(CATEGORY_ID)).toEqual(['food', 'home', 'bills', 'transport', 'shopping', 'health', 'fun', 'travel', 'family', 'fees', 'care', 'gifts', 'pets', 'other'])
    expect(Object.values(FOOD_SUB)).toEqual(['delivery', 'dining', 'groceries'])
    const old = { Housing: 'home', 'Food & Dining': 'food', Transport: 'transport', Entertainment: 'fun', Shopping: 'shopping', 'Bills & Utilities': 'bills', Healthcare: 'health', Other: 'other' }
    for (const [name, id] of Object.entries(old)) {
      expect(categoryId(name)).toBe(id)
      expect(categoryValue(id)).toBe(name)
    }
    expect(categoryValue(FOOD_SUB.GROCERIES)).toBe('Food & Dining')
    expect(subOf('Food & Dining', 'dining')).toBe('dining')
    expect(subOf('Shopping', 'dining')).toBeNull()
  })

  test('a budget on food includes its sub-types', () => {
    const spend = aggregateSpend([row(100, { category: 'Food & Dining', category_sub: 'delivery' }), row(50, { category: 'Food & Dining' })], START, END)
    expect(budgetStatus([{ id: 'b', category: 'Food & Dining', amount: 300 }], spend, END, at(5)).categories[0].spent).toBe(150)
  })

  test('add, rename, hide, delete with a chosen destination', async () => {
    await expect(addCategory({ name: 'travel' })).resolves.toMatchObject({ ok: false })
    const { value } = await addCategory({ name: 'Hobby' })
    expect(await renameCategory(value, 'Craft')).toMatchObject({ ok: true })
    expect(categoryLabel(value)).toBe('Craft')
    expect(categoryNameError('Hobby')).toBeTruthy() // still the stored value
    await renameCategory('Pets', 'Animals')
    expect(categoryLabel('Pets')).toBe('Animals')
    await setCategoryHidden(value, true)
    expect(pickerCategories().map(c => c.value)).not.toContain(value)
    expect(allCategories().map(c => c.value)).toContain(value)
    expect(await setCategoryHidden('Other', true)).toEqual({ ok: false })

    const tx = await createTransaction({ amount: 10, category: value })
    await createRule({ pattern: 'hobbyshop', mapped_merchant: 'Hobby shop', category: value })
    await database.write(() => database.collections.get('budgets').create(b => { b.category = value; b.amount = 5 }))
    expect(await categoryUsage(value)).toMatchObject({ payments: 1, rules: 1, budgets: 1, inUse: true })
    expect(await deleteCategory(value)).toEqual({ ok: false, reason: 'needs_target' })
    expect(await deleteCategory('Pets', 'Other')).toEqual({ ok: false, reason: 'built_in' })
    expect(await deleteCategory(value, 'Shopping')).toEqual({ ok: true, moved: 1 })
    expect(tx.category).toBe('Shopping')
    expect((await fetchRules())[0].category).toBe('Shopping')
    expect(await database.collections.get('budgets').query().fetchCount()).toBe(0)
  })

  test('backup carries them, an older backup restores, and delete all removes them', async () => {
    const { value } = await addCategory({ name: 'Garden' })
    const backup = JSON.parse(JSON.stringify(await buildBackupObject()))
    expect(backup.tables.categories.map(c => c.value)).toContain(value)
    await wipeAllData()
    expect(allCategories().map(c => c.value)).not.toContain(value)
    await restoreBackupObject(backup)
    expect(allCategories().map(c => c.value)).toContain(value)

    const older = JSON.parse(JSON.stringify(backup))
    delete older.tables.categories
    older.tables.transactions = [{ id: 'old1', amount: 40, type: 'DEBIT', merchant: 'Shop', category: 'Healthcare', source: 'SMS', timestamp: at(5), needs_review: false, is_deleted: false, transfer: 'USER' }]
    await restoreBackupObject(older)
    expect(allCategories().map(c => c.value)).not.toContain(value)
    const restored = await database.collections.get('transactions').find('old1')
    expect(restored.category).toBe('Healthcare')
    expect(restored.kind ?? null).toBeNull()
    expect(effectiveKind(restored)).toBe(KIND.TRANSFER)
  })
})

describe('chosen kinds and payee usual kind', () => {
  beforeEach(() => wipeAllData())

  test('the user choice wins over a rule, and the transfer switch replaces a chosen kind', async () => {
    const a = await createTransaction({ amount: 100, merchant: 'Example Broker' })
    const b = await createTransaction({ amount: 200, merchant: 'Example Broker' })
    await setKind(a, KIND.SPEND)
    const { rule } = await createRule({ pattern: 'Example Broker', mapped_merchant: 'Example Broker', kind: KIND.INVEST })
    expect(b.kind ?? null).toBeNull() // past totals do not change by themselves
    expect((await previewRule(rule)).kindChanges.map(t => t.id)).toEqual([b.id])
    await updateRule(rule, {}, { applyKindToPast: true })
    expect([a.kind, a.kind_source, b.kind, b.kind_source]).toEqual(['SPEND', 'USER', 'INVEST', 'RULE'])
    await setTransferFlag(b, false)
    expect(b.kind ?? null).toBeNull()
    await updateRule(rule, {}, { applyKindToPast: true })
    expect(effectiveKind(b)).toBe(KIND.SPEND)
    expect(await setKind(a, KIND.INCOME)).toEqual({ ok: false, reason: 'not_allowed' })
  })

  test('remember saves the payee once and leaves earlier payments alone unless asked', async () => {
    const earlier = await createTransaction({ amount: 100, merchant: 'Payee One' })
    const tx = await createTransaction({ amount: 100, merchant: 'Payee One' })
    await setPayeeUsual(tx, { kind: KIND.TRANSFER, category: 'Family & Education', remember: true })
    await setPayeeUsual(tx, { kind: KIND.SPEND, remember: true })
    const rules = await fetchRules()
    expect(rules).toHaveLength(1)
    expect(rules[0]).toMatchObject({ kind: 'SPEND', category: 'Family & Education' })
    expect(earlier.category ?? null).toBeNull()
    expect(earlier.kind ?? null).toBeNull()
  })

  test('choosing cash fills the pocket', async () => {
    const tx = await createTransaction({ amount: 500 })
    await setKind(tx, KIND.CASH)
    expect(tx.to_account_id).toBeTruthy()
    expect(effectiveKind(tx)).toBe(KIND.CASH)
  })
})

describe('capture', () => {
  const body = 'Rs.500.00 debited from A/c XX1111 on 05-10-26 to VPA examplefund@okbank (UPI Ref 100000000001). -Test Bank'
  const sms = { sender: 'VM-HDFCBK', body, timestamp: at(5) }
  const rules = [{ id: 'x', pattern: 'examplefund', mapped_merchant: 'Example Fund', category: 'Other', kind: KIND.INVEST }]

  test('a new payment takes the payee usual kind; importing it again changes nothing', () => {
    const first = planIngest([sms], { rules, existing: [] })
    expect(first.creates[0]).toMatchObject({ kind: 'INVEST', kind_source: 'RULE' })
    const stored = { ...first.creates[0], id: 'saved', kind: 'SPEND', kind_source: 'USER' }
    const again = planIngest([sms], { rules, existing: [stored] })
    expect(again.creates).toHaveLength(0)
    expect(again.updates).toHaveLength(0)
  })

  test('a bank message merged into a hand entry keeps the entry choices', () => {
    const manual = row(500, { id: 'm', source: 'MANUAL', category: 'Travel', kind: 'SPEND', kind_source: 'USER', timestamp: at(5) })
    const { updates } = planIngest([sms], { rules, existing: [manual] })
    expect(updates[0].id).toBe('m')
    expect(updates[0].patch).not.toHaveProperty('category')
    expect(updates[0].patch).not.toHaveProperty('kind')
  })

  test('a cash withdrawal keeps the cash rules whatever the payee rule says', () => {
    const atm = { sender: 'VM-HDFCBK', body: 'Rs.2000.00 withdrawn at ATM from A/c XX1111 on 05-10-26. -Test Bank', timestamp: at(6) }
    const { creates } = planIngest([atm], { rules: [{ ...rules[0], pattern: 'ATM', kind: KIND.SPEND }], existing: [] })
    expect(creates[0]).toMatchObject({ transfer: 'AUTO', kind: null })
    expect(effectiveKind(creates[0])).toBe(KIND.CASH)
  })
})
