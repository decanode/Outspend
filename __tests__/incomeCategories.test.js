// N15: income categories, the profit part of investment money coming back, and salary cycles.
import { Database } from '@nozbe/watermelondb'
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs'
import { appSchema, tableSchema } from '@nozbe/watermelondb'
import schema from '../src/db/schema'
import migrations from '../src/db/migrations'
import Transaction from '../src/db/models/Transaction'
import { database } from '../src/db'
import {
  CATEGORY_NAMES, INCOME_CATEGORIES, SALARY_CATEGORY, PROFIT_CATEGORY, UNCATEGORIZED,
  pickerCategories, categoryLabel, setCategoryDefs,
} from '../src/constants/categories'
import { aggregateSpend, incomeTotal, incomeByCategory, investedTotal, accountBalance } from '../src/services/Analytics'
import { salaryAnchors, isSalaryCredit, shouldAskSalary } from '../src/services/PayCycle'
import { detectSalary } from '../src/services/Planning'
import { categorize } from '../src/services/RuleEngine'
import { quickCategories, buildEntry } from '../src/services/EntryInput'
import { categoryOptions } from '../src/services/ActivityView'
import { filterTransactions, DEFAULT_FILTERS } from '../src/services/LedgerFilter'
import { toCsv, buildReportHtml } from '../src/services/ExportFormat'
import { analyzePeriod, makePeriod } from '../src/services/Insights'
import { addCategory, renameCategory, setCategoryHidden, deleteCategory } from '../src/data/categories'
import { createTransaction, wipeAllData } from '../src/data/transactions'
import { createRule } from '../src/data/rules'
import { setKind, setInvestReturn, setPayeeUsual } from '../src/data/kinds'
import { createRecord, addLeg, linkableAmount } from '../src/data/pass'
import { buildBackupObject, restoreBackupObject } from '../src/services/Backup'
import { toPlain } from '../src/data/util'

jest.mock('../src/db', () => {
  const { makeDatabase } = require('./dbHarness')
  return { database: makeDatabase() }
})

const DAY = 86400000
const at = (day, month = 9) => new Date(2026, month, day, 12).getTime()
const START = new Date(2026, 9, 1).getTime()
const END = new Date(2026, 10, 1).getTime()
const row = (fields) => ({ id: String(Math.random()), amount: 100, type: 'CREDIT', merchant: 'Acme Works', timestamp: at(3), is_deleted: false, ...fields })
const all = async () => (await database.collections.get('transactions').query().fetch()).map(toPlain)
const fresh = async (tx) => toPlain(await database.collections.get('transactions').find(tx.id))
const add = (fields) => createTransaction({ amount: 100, merchant: 'Acme Works', type: 'CREDIT', timestamp: at(3), ...fields })
const totals = (txs) => ({ spent: aggregateSpend(txs, START, END).total, income: incomeTotal(txs, START, END), invested: investedTotal(txs, START, END) })

beforeEach(async () => {
  await wipeAllData()
  setCategoryDefs([])
})

describe('the two sides stay apart', () => {
  test('pickers, quick choices and filters offer one side', () => {
    const income = pickerCategories(true).map(c => c.value)
    expect(income).toEqual(INCOME_CATEGORIES.map(c => c.name))
    expect(pickerCategories().map(c => c.value)).toEqual(CATEGORY_NAMES)
    const history = [row({ category: 'Shopping' }), row({ category: PROFIT_CATEGORY })]
    const picks = quickCategories({ type: 'CREDIT', amount: 100 }, history, at(4))
    expect(picks[0]).toBe(PROFIT_CATEGORY)
    expect(picks.every(v => income.includes(v))).toBe(true)
    expect(quickCategories({ type: 'DEBIT', amount: 100 }, history, at(4)).some(v => income.includes(v))).toBe(false)
    expect(categoryOptions('CREDIT').some(o => o.value === 'Shopping')).toBe(false)
    expect(categoryOptions('DEBIT').some(o => income.includes(o.value))).toBe(false)
  })

  test('rules and keyword guesses never cross sides', () => {
    const rules = [{ id: 'r', pattern: 'Acme', mapped_merchant: 'Acme Works', category: 'Shopping' }]
    expect(categorize({ type: 'CREDIT', merchant: 'Acme Works' }, rules).category).toBeNull()
    expect(categorize({ type: 'DEBIT', merchant: 'Acme Works' }, rules).category).toBe('Shopping')
    const earned = [{ ...rules[0], category: SALARY_CATEGORY }]
    expect(categorize({ type: 'DEBIT', merchant: 'Acme Works' }, earned).category).toBeNull()
    expect(categorize({ type: 'CREDIT', merchant: 'Acme Works' }, earned).category).toBe(SALARY_CATEGORY)
    expect(categorize({ type: 'CREDIT', merchant: 'Netflix' }, []).category).toBeNull()
  })

  test('applying a rule to earlier payments changes only the matching side, and no total', async () => {
    const paid = await add({ type: 'DEBIT', category: 'Shopping' })
    const got = await add({ category: null })
    const before = totals(await all())
    await createRule({ pattern: 'Acme', mapped_merchant: 'Acme Works', category: SALARY_CATEGORY })
    expect((await fresh(paid)).category).toBe('Shopping')
    expect((await fresh(got)).category).toBe(SALARY_CATEGORY)
    expect(totals(await all())).toEqual(before)
    await setPayeeUsual(got, { category: 'Shopping' })
    expect((await fresh(got)).category).toBe(SALARY_CATEGORY)
  })

  test('spending views never show an income category', () => {
    const refund = row({ type: 'REFUND', category: PROFIT_CATEGORY, amount: 40 })
    const buy = row({ type: 'DEBIT', category: 'Shopping' })
    expect(aggregateSpend([buy, refund], START, END).categories.map(c => c.name)).toEqual(['Shopping'])
  })

  test('the form saves a fitting category and keeps an old one on an unchanged edit', () => {
    const draft = { mode: 'payment', direction: 'CREDIT', amount: '50', merchant: 'Acme', category: 'Shopping', date: '2026-10-03', notes: '', tags: '' }
    const options = { now: at(5), decimal: '.', decimals: 2 }
    expect(buildEntry(draft, {}, options).values.category).toBeNull()
    expect(buildEntry({ ...draft, category: SALARY_CATEGORY }, {}, options).values.category).toBe(SALARY_CATEGORY)
    expect(buildEntry({ ...draft, direction: 'DEBIT', category: SALARY_CATEGORY }, {}, options).values.category).toBeNull()
    const stored = { id: 'x', type: 'CREDIT', category: 'Shopping', timestamp: at(3), amount: 50 }
    expect(buildEntry(draft, stored, options).values.category).toBe('Shopping')
  })
})

describe('the user\'s own income categories', () => {
  test('add, rename, hide and delete stay on the income side', async () => {
    const spend = await addCategory({ name: 'Consulting' })
    const earned = await addCategory({ name: 'Consulting', income: true })
    expect(earned).toEqual({ ok: true, value: 'income:Consulting' })
    expect(spend.value).toBe('Consulting')
    expect((await addCategory({ name: 'salary', income: true })).ok).toBe(false)
    expect((await addCategory({ name: 'income:x' })).ok).toBe(false)
    await renameCategory(earned.value, 'Advice')
    expect(categoryLabel(earned.value)).toBe('Advice')
    expect(pickerCategories().some(c => c.value === earned.value)).toBe(false)
    expect((await setCategoryHidden('income:other_income', true)).ok).toBe(false)
    await setCategoryHidden(SALARY_CATEGORY, true)
    expect(pickerCategories(true).some(c => c.value === SALARY_CATEGORY)).toBe(false)
    const tx = await add({ category: earned.value })
    expect(await deleteCategory(earned.value, 'Shopping')).toEqual({ ok: false, reason: 'needs_target' })
    expect(await deleteCategory(earned.value, PROFIT_CATEGORY)).toEqual({ ok: true, moved: 1 })
    expect((await fresh(tx)).category).toBe(PROFIT_CATEGORY)
  })
})

describe('income by category', () => {
  test('old rows with an old or no category count as before, grouped as no income category', () => {
    const txs = [row({ amount: 1000 }), row({ amount: 200, category: 'Shopping' }), row({ amount: 5000, category: SALARY_CATEGORY })]
    expect(incomeTotal(txs, START, END)).toBe(6200)
    expect(incomeByCategory(txs, START, END)).toEqual([{ name: SALARY_CATEGORY, amount: 5000 }, { name: UNCATEGORIZED, amount: 1200 }])
    const report = buildReportHtml(analyzePeriod(txs, makePeriod('MONTH', at(3)), at(20)), 'October')
    expect(report).toContain('Income by category')
    expect(report).toContain('No income category')
    expect(toCsv([txs[2]])).toContain(',Salary,')
  })
})

describe('investment money coming back', () => {
  test('the profit part is income, the rest is not, and balances do not move', async () => {
    await add({ type: 'DEBIT', amount: 1000, kind: 'INVEST' })
    const back = await add({ amount: 1200, timestamp: at(9), account_id: 'bank' })
    const account = { id: 'bank', balance: 0, last_reconciled_at: 0 }
    expect(await setInvestReturn(back, 200)).toEqual({ ok: true })
    const txs = await all()
    expect(totals(txs)).toEqual({ spent: 0, income: 200, invested: 1000 })
    expect(incomeByCategory(txs, START, END)).toEqual([{ name: PROFIT_CATEGORY, amount: 200 }])
    expect(accountBalance(account, txs)).toBe(1200)
    expect(filterTransactions(txs, { ...DEFAULT_FILTERS, category: PROFIT_CATEGORY }).map(t => t.id)).toEqual([back.id])
    expect(toCsv([await fresh(back)]).trim().endsWith(',INVEST,,200')).toBe(true)
  })

  test('on a reversal of the investment only the original money comes off invested', async () => {
    const put = await add({ type: 'DEBIT', amount: 1000, kind: 'INVEST' })
    const back = await add({ type: 'REFUND', amount: 1000, timestamp: at(9) })
    await back.database.write(() => back.update(r => { r.linked_transaction_id = put.id }))
    await setInvestReturn(back, 100)
    expect(totals(await all())).toEqual({ spent: 0, income: 100, invested: 100 })
  })

  test('parts never exceed the amount, and a different kind drops the profit part', async () => {
    const back = await add({ amount: 500 })
    expect(await setInvestReturn(back, 501)).toEqual({ ok: false, reason: 'too_big' })
    expect(await setInvestReturn(back, -1)).toEqual({ ok: false, reason: 'amount' })
    expect(await setInvestReturn(await add({ type: 'DEBIT' }), 1)).toEqual({ ok: false, reason: 'not_allowed' })
    await setInvestReturn(back, 500)
    // An amount corrected downwards still never counts more than the payment.
    expect(incomeTotal([{ ...(await fresh(back)), amount: 300 }], START, END)).toBe(300)
    await setKind(back, 'INCOME')
    expect((await fresh(back)).gain_amount).toBeNull()
    expect(incomeTotal(await all(), START, END)).toBe(500)
  })

  test('passing-through money and profit can never take the same part', async () => {
    const back = await add({ amount: 1000 })
    const { id } = await createRecord({ title: 'Hand-over A' })
    await addLeg(id, { role: 'BORROWED', transactionId: back.id, principal: 700 })
    expect(await setInvestReturn(back, 400)).toEqual({ ok: false, reason: 'passing' })
    expect(await setInvestReturn(back, 300)).toEqual({ ok: true })
    expect(await linkableAmount(back.id, 'BORROWED')).toBe(0)
    expect(await addLeg(id, { role: 'BORROWED', transactionId: back.id, principal: 1 })).toMatchObject({ ok: false, reason: 'too_big' })
    expect(incomeTotal(await all(), START, END)).toBe(300)
  })

  test('backups carry the profit part, older ones restore without it, and delete all removes it', async () => {
    const back = await add({ amount: 900 })
    await setInvestReturn(back, 90)
    const backup = await buildBackupObject()
    await wipeAllData()
    expect(await all()).toEqual([])
    await restoreBackupObject(backup)
    expect((await fresh(back)).gain_amount).toBe(90)
    const older = { ...backup, tables: { ...backup.tables, transactions: backup.tables.transactions.map(({ gain_amount, ...t }) => t) } }
    await restoreBackupObject(older)
    expect((await fresh(back)).gain_amount ?? null).toBeNull()
  })
})

describe('salary and pay cycles', () => {
  const source = { key: 'acmeworks', merchant: 'Acme Works' }
  const salary = row({ amount: 5000, timestamp: at(1, 8), category: null })
  const bonus = row({ amount: 900, timestamp: at(1, 8) + 20 * DAY })

  test('a bonus given another income category starts no new cycle, whatever its amount', () => {
    expect(salaryAnchors([salary, bonus], source)).toHaveLength(2) // nothing chosen: as before
    for (const category of ['income:other_income', 'income:business', 'income:Bonus']) {
      expect(salaryAnchors([salary, { ...bonus, amount: 5000, category }], source)).toEqual([salary.timestamp])
    }
    expect(salaryAnchors([salary, { ...bonus, category: SALARY_CATEGORY }], source)).toHaveLength(2)
    expect(salaryAnchors([salary, { ...bonus, category: 'Shopping' }], source)).toHaveLength(2) // old data
    // It is still money from the salary sender for the period's income.
    expect(isSalaryCredit({ ...bonus, category: 'income:other_income' }, source)).toBe(true)
  })

  test('the question is asked only for a new sender of a Salary credit', () => {
    expect(shouldAskSalary(salary, SALARY_CATEGORY, null)).toBe(true)
    expect(shouldAskSalary(salary, SALARY_CATEGORY, source)).toBe(false)
    expect(shouldAskSalary(salary, PROFIT_CATEGORY, null)).toBe(false)
    expect(shouldAskSalary({ ...salary, type: 'DEBIT' }, SALARY_CATEGORY, null)).toBe(false)
    expect(shouldAskSalary({ ...salary, merchant: 'Unknown Vendor' }, SALARY_CATEGORY, null)).toBe(false)
  })

  test('other income is never suggested as a salary', () => {
    const paid = [8, 9].map(m => row({ amount: 100000, timestamp: at(1, m) }))
    expect(detectSalary(paid, at(5))).toBeTruthy()
    expect(detectSalary(paid.map(t => ({ ...t, category: 'income:business' })), at(5))).toBeNull()
  })
})

describe('upgrade from v7', () => {
  const schemaV7 = appSchema({
    version: 7,
    tables: Object.values(schema.tables)
      .map(t => tableSchema({ name: t.name, columns: t.columnArray.filter(c => c.name !== 'gain_amount') })),
  })

  test('keeps every value and every total', async () => {
    const before = new LokiJSAdapter({
      useWebWorker: false, useIncrementalIndexedDB: false, dbName: 'upgrade8', schema: schemaV7,
      migrations: { ...migrations, sortedMigrations: migrations.sortedMigrations.filter(m => m.toVersion <= 7), maxVersion: 7 },
    })
    const old = new Database({ adapter: before, modelClasses: [Transaction] })
    const rows = [
      { id: 'a', amount: 900, type: 'DEBIT', my_share: 300, category: 'Shopping' },
      { id: 'b', amount: 5000, type: 'CREDIT' },
      { id: 'c', amount: 250, type: 'CREDIT', category: 'Other' },
      { id: 'd', amount: 700, type: 'DEBIT', kind: 'INVEST', kind_source: 'USER' },
      { id: 'e', amount: 800, type: 'CREDIT', kind: 'INVEST', kind_source: 'USER' },
    ].map(r => ({ merchant: 'Shop', timestamp: at(3), source: 'SMS', needs_review: false, is_deleted: false, ...r }))
    await old.write(async () => {
      for (const r of rows) {
        await old.collections.get('transactions').create(model => {
          model._raw.id = r.id
          for (const [k, v] of Object.entries(r)) if (k !== 'id') model._setRaw(k, v)
        })
      }
    })
    const expected = totals(rows)
    const upgraded = new Database({ adapter: await before.testClone({ schema, migrations }), modelClasses: [Transaction] })
    const stored = await Promise.all(rows.map(r => upgraded.collections.get('transactions').find(r.id)))
    stored.forEach((model, i) => {
      for (const [k, v] of Object.entries(rows[i])) if (k !== 'id') expect(model[k]).toBe(v)
      expect(model.gain_amount ?? null).toBeNull()
    })
    expect(totals(stored.map(toPlain))).toEqual(expected)
    expect(expected).toEqual({ spent: 300, income: 5250, invested: 700 })
  })
})
