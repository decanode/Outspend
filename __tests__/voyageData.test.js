// N23 Voyage against a real (in-memory) database: the facts for the set-up screens and the whole state.
// Every name and figure is made up.
import { database } from '../src/db'
import { createAccount } from '../src/data/accounts'
import { createAsset } from '../src/data/assets'
import { createLoan, setLoanClosed } from '../src/data/loans'
import { saveBudget, fetchBudgets } from '../src/data/budgets'
import { OVERALL } from '../src/services/Budgets'
import { loadSetupFacts, loadVoyageState, saveHouseholdBudget, saveVoyageIncome, incomeOf, commitVoyageState, setVoyageGentle } from '../src/data/voyage'
import { budgetFromLines } from '../src/services/VoyageSetup'
import { getSettings, updateSettings, DEFAULT_SETTINGS } from '../src/services/Settings'
import { tierFor } from '../src/services/Voyage'
import { setRegion } from '../src/regions'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/PostChange', () => ({ afterChange: jest.fn(async () => {}), afterLiveCapture: jest.fn(async () => {}) }))

const DAY = 86400000
const MONTH = 30.4375 * DAY
const NOW = new Date(2026, 11, 10, 12, 0).getTime()

beforeAll(() => setRegion('IN'))
beforeEach(async () => {
  await database.write(() => database.unsafeResetDatabase())
  await updateSettings({ ...DEFAULT_SETTINGS })
})

describe('the set-up facts', () => {
  test('savings and cash come from the accounts, never typed twice', async () => {
    await createAccount({ name: 'Main savings', type: 'SAVINGS', balance: 142000 })
    await createAccount({ name: 'Wallet', type: 'WALLET', balance: 3000 })
    await createAccount({ name: 'Cash', type: 'CASH', balance: 8000 })
    await createAccount({ name: 'No balance yet', type: 'SAVINGS', balance: 0, no_balance: true })
    const f = await loadSetupFacts(NOW)
    expect(f.savings).toBe(145000)
    expect(f.cash).toBe(8000)
    expect(f.balancesUnset).toBe(1)
  })

  test('what the user owns, the loans still open and a budget already set', async () => {
    await createAsset({ type: 'gold', label: 'Coins', value: 40000 })
    await createAsset({ type: 'fd_rd', label: 'Deposit', value: 200000 })
    await createLoan({ lender: 'Home loan', emi_amount: 28500, owed_amount: 1800000, owed_at: NOW })
    const old = await createLoan({ lender: 'Old loan', emi_amount: 1000 })
    await setLoanClosed(old.id, true)
    await saveBudget(OVERALL, 50000)
    const f = await loadSetupFacts(NOW)
    expect(f.assetsTotal).toBe(240000)
    expect(f.assets).toHaveLength(2)
    expect(f.loans.map(l => l.lender)).toEqual(['Home loan'])
    expect(f.overallBudget).toBe(50000)
    expect(f.gentle).toBe(true)
    expect(f.income).toBeNull()
  })

  test('with nothing yet, everything is empty and nothing throws', async () => {
    const f = await loadSetupFacts(NOW)
    expect(f).toMatchObject({ overallBudget: null, detectedSalary: null, income: null, savings: 0, cash: 0, assets: [], assetsTotal: 0, loans: [] })
  })
})

describe('saving from the set-up', () => {
  test('the household budget becomes the overall budget and one budget per line', async () => {
    const r = budgetFromLines({ rent: '18000', groceries: '7000', other: '4000' })
    await saveHouseholdBudget(r.lines, r.total)
    const rows = (await fetchBudgets()).map(b => [b.category, b.amount]).sort()
    expect(rows).toEqual([[OVERALL, 29000], ['Food & Dining', 7000], ['Housing', 18000], ['Other', 4000]])
    // saving again changes the amounts, it does not add copies
    const again = budgetFromLines({ rent: '20000' })
    await saveHouseholdBudget(again.lines, again.total)
    const after = (await fetchBudgets()).map(b => [b.category, b.amount]).sort()
    expect(after).toEqual([[OVERALL, 20000], ['Food & Dining', 7000], ['Housing', 20000], ['Other', 4000]])
  })

  test('income and gentle mode are remembered', async () => {
    await saveVoyageIncome(85000)
    await setVoyageGentle(false)
    const s = await getSettings()
    expect(s.voyageIncome).toBe(85000)
    expect(s.voyageGentle).toBe(false)
    expect((await loadSetupFacts(NOW)).gentle).toBe(false)
    expect((await loadSetupFacts(NOW)).income).toBe(85000)
  })

  test('take-home pay: what was typed wins, then the salary the app saw, then nothing', () => {
    expect(incomeOf({ voyageIncome: 90000 }, { amount: 85000 })).toBe(90000)
    expect(incomeOf({ voyageIncome: null }, { amount: 85000 })).toBe(85000)
    expect(incomeOf({ voyageIncome: null }, null)).toBe(0)
    expect(incomeOf({ voyageIncome: 0 }, undefined)).toBe(0)
  })
})

describe('the whole voyage', () => {
  test('net worth: balances and what is owned, less what is owed, and the boat that follows', async () => {
    await createAccount({ name: 'Main savings', type: 'SAVINGS', balance: 1200000 })
    await createAsset({ type: 'real_estate', label: 'Flat', value: 4500000 })
    await createLoan({ lender: 'Home loan', emi_amount: 28500, owed_amount: 1800000, owed_at: NOW, end_date: NOW + 120 * MONTH })
    const { state } = await loadVoyageState(NOW)
    expect(state.accountsNet).toBe(1200000)
    expect(state.assetsTotal).toBe(4500000)
    expect(state.loansOwed).toBe(1800000)
    expect(state.netWorth).toBe(3900000)
    expect(state.tier).toBe(tierFor(3900000))
    expect(state.holes).toHaveLength(1)
    expect(state.holes[0].estimated).toBe(false)
  })

  test('a loan with no figure is estimated from the EMI and the months left, and flagged', async () => {
    await createLoan({ lender: 'Bike loan', emi_amount: 3200, interest_rate: 0, end_date: NOW + 12 * MONTH })
    const { state } = await loadVoyageState(NOW)
    expect(state.loansOwed).toBe(38400)
    expect(state.loansEstimated).toBe(true)
  })

  test('the sea is the pot: no budget means a calm sea that says so, a budget makes it follow the spending', async () => {
    const none = await loadVoyageState(NOW)
    expect(none.state.noBudget).toBe(true)
    expect(none.state.seaState).toBe('calm')
    await saveBudget(OVERALL, 30000)
    const withBudget = await loadVoyageState(NOW)
    expect(withBudget.pot.available).toBe(true)
    expect(withBudget.state.noBudget).toBe(false)
    expect(withBudget.state.coins).toBe(1) // nothing spent yet
  })

  test('income for the holes: typed, else the salary seen, else the biggest leak', async () => {
    await createLoan({ lender: 'Car loan', emi_amount: 20000 })
    expect((await loadVoyageState(NOW)).state.holes[0].radius).toBe(20) // no income known
    await saveVoyageIncome(100000)
    const r = (await loadVoyageState(NOW)).state.holes[0].radius
    expect(r).toBeCloseTo(3 + 34 * Math.sqrt(0.2), 5)
  })

  test('remembering a voyage lets the next one tell what changed', async () => {
    await createLoan({ lender: 'Short loan', emi_amount: 5000, owed_amount: 10000, owed_at: NOW, end_date: NOW + 2 * MONTH })
    const first = (await loadVoyageState(NOW)).state
    expect(first.events).toEqual([])
    await commitVoyageState(first)
    expect((await getSettings()).voyageSummary.loanIds).toHaveLength(1)
    const later = (await loadVoyageState(NOW + 4 * MONTH)).state // the loan has ended by then
    expect(later.events.map(e => e.type)).toContain('loanClosed')
    expect(later.holes).toHaveLength(0)
  })

  test('an empty app still gives a whole state', async () => {
    const { state } = await loadVoyageState(NOW)
    expect(state.tier).toBe(0)
    expect(state.holes).toEqual([])
    expect(Number.isFinite(state.netWorth)).toBe(true)
  })
})
