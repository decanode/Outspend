// N23 data layer: the assets table, the two new loan fields, backup and wipe. All figures are made up.
import { database } from '../src/db'
import { createAsset, updateAsset, deleteAsset, fetchAssets } from '../src/data/assets'
import { createLoan, fetchLoans } from '../src/data/loans'
import { ASSET_TYPES, assetProblem, totalAssets, assetTypeLabel, MAX_ASSET_VALUE } from '../src/services/Assets'
import { buildBackupObject, validateBackup, backupCounts, backupSettings } from '../src/services/Backup'
import { wipeAllData } from '../src/data/transactions'
import { DEFAULT_SETTINGS } from '../src/services/Settings'

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/PostChange', () => ({ afterChange: jest.fn(async () => {}), afterLiveCapture: jest.fn(async () => {}) }))

beforeEach(async () => { await database.write(() => database.unsafeResetDatabase()) })

describe('asset rules', () => {
  test('savings and cash are counted from their accounts, so they are not asset rows (no double counting)', () => {
    const keys = ASSET_TYPES.map(t => t.key)
    expect(keys).not.toContain('bank_savings')
    expect(keys).not.toContain('cash')
    expect(keys).toEqual(expect.arrayContaining(['fd_rd', 'mutual_funds', 'stocks', 'gold', 'ppf_epf_nps', 'real_estate', 'vehicle', 'other']))
  })

  test('what can and cannot be saved', () => {
    const ok = { type: 'gold', label: 'Necklace', value: 80000 }
    expect(assetProblem(ok)).toBeNull()
    expect(assetProblem({ ...ok, type: 'bank_savings' })).toMatch(/kind/)
    expect(assetProblem({ ...ok, label: '   ' })).toMatch(/name/)
    expect(assetProblem({ ...ok, label: 'x'.repeat(41) })).toMatch(/40/)
    expect(assetProblem({ ...ok, value: NaN })).toMatch(/worth/)
    expect(assetProblem({ ...ok, value: '5' })).toMatch(/worth/)
    expect(assetProblem({ ...ok, value: -1 })).toMatch(/below zero/)
    expect(assetProblem({ ...ok, value: MAX_ASSET_VALUE + 1 })).toMatch(/more than/)
    expect(assetProblem({ ...ok, value: 0 })).toBeNull()
  })

  test('totals ignore broken rows and round to the paisa', () => {
    expect(totalAssets([{ value: 100.004 }, { value: 50.006 }, { value: NaN }, { value: -5 }, {}])).toBe(150.01)
    expect(totalAssets([])).toBe(0)
    expect(assetTypeLabel('real_estate')).toBe('Home or land')
    expect(assetTypeLabel('nonsense')).toBe('Something else')
  })
})

describe('assets in the database', () => {
  test('create, change and delete', async () => {
    const a = await createAsset({ type: 'fd_rd', label: '  Fixed deposit ', value: 200000 })
    let rows = await fetchAssets()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ type: 'fd_rd', label: 'Fixed deposit', value: 200000 })
    expect(rows[0].created_at).toBeGreaterThan(0)
    await updateAsset(a.id, { type: 'fd_rd', label: 'Fixed deposit', value: 210000 })
    rows = await fetchAssets()
    expect(rows[0].value).toBe(210000)
    expect(rows[0].updated_at).toBeGreaterThanOrEqual(rows[0].created_at)
    await deleteAsset(a.id)
    expect(await fetchAssets()).toHaveLength(0)
  })

  test('a bad value is refused before anything is written', async () => {
    await expect(createAsset({ type: 'gold', label: 'Ring', value: -4 })).rejects.toThrow(/below zero/)
    await expect(createAsset({ type: 'cash', label: 'Wallet', value: 100 })).rejects.toThrow(/kind/)
    expect(await fetchAssets()).toHaveLength(0)
  })
})

describe('loans keep the two new optional fields', () => {
  test('a loan saved the old way has them empty, a new one carries them', async () => {
    await createLoan({ lender: 'Old Style Finance', emi_amount: 5000 })
    await createLoan({ lender: 'New Style Finance', emi_amount: 28500, interest_rate: 8.75, started_at: 1700000000000 })
    const rows = (await fetchLoans()).sort((a, b) => a.lender.localeCompare(b.lender))
    expect(rows.find(l => l.lender === 'Old Style Finance')).toMatchObject({ interest_rate: null, started_at: null })
    expect(rows.find(l => l.lender === 'New Style Finance')).toMatchObject({ interest_rate: 8.75, started_at: 1700000000000 })
  })
})

describe('backup and wipe', () => {
  test('assets and the voyage settings travel in a backup', async () => {
    await createAsset({ type: 'gold', label: 'Coins', value: 40000 })
    const backup = validateBackup(await buildBackupObject())
    expect(backupCounts(backup).assets).toBe(1)
    expect(backup.tables.assets[0]).toMatchObject({ type: 'gold', label: 'Coins', value: 40000 })
    const kept = backupSettings({ settings: { voyageGentle: false, voyagePreviousTier: 4, voyageIncome: 85000, voyageSetupDone: true, isOnboarded: false, hacked: 1 } })
    expect(kept).toEqual({ voyageGentle: false, voyagePreviousTier: 4, voyageIncome: 85000, voyageSetupDone: true })
  })

  test('an older backup without assets still validates', async () => {
    const backup = await buildBackupObject()
    delete backup.tables.assets
    expect(() => validateBackup(backup)).not.toThrow()
    expect(backupCounts(backup).assets).toBe(0)
  })

  test('delete all data empties assets too', async () => {
    await createAsset({ type: 'vehicle', label: 'Scooter', value: 30000 })
    await wipeAllData()
    expect(await fetchAssets()).toHaveLength(0)
  })

  test('new installs start in gentle mode', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ voyageGentle: true, voyagePreviousTier: null, voyageIncome: null, voyageSetupDone: false })
  })
})

describe('monthly additions (SIP, RD)', () => {
  const { currentValue, dueCount, hasMonthly, hasRate } = require('../src/services/Assets')
  const at = (y, m, d) => new Date(y, m - 1, d, 9).getTime()
  const sip = { type: 'mutual_funds', label: 'SIP', value: 100000, monthly_amount: 5000, day_of_month: 5, value_as_of: at(2026, 1, 10) }

  test('counts each monthly date after the value was typed, up to now', () => {
    expect(dueCount(at(2026, 1, 10), at(2026, 4, 5), 5)).toBe(3) // 5 Feb, 5 Mar, 5 Apr
    expect(dueCount(at(2026, 1, 10), at(2026, 4, 4), 5)).toBe(2)
    expect(dueCount(at(2026, 1, 3), at(2026, 1, 20), 5)).toBe(1) // 5 Jan is after the 3rd
    expect(dueCount(at(2026, 1, 5), at(2026, 1, 5), 5)).toBe(0)
  })
  test('day 31 uses the last day of a short month', () => {
    expect(dueCount(at(2026, 1, 31), at(2026, 3, 1), 31)).toBe(1) // 28 Feb
    expect(dueCount(at(2026, 1, 31), at(2026, 3, 31), 31)).toBe(2)
  })
  test('adds the monthly amount for each date, and says it is an estimate', () => {
    const v = currentValue(sip, at(2026, 4, 6))
    expect(v).toEqual({ value: 115000, added: 15000, months: 3, estimated: true })
  })
  test('a rate grows the balance by a twelfth of it each month', () => {
    const rd = { type: 'fd_rd', label: 'RD', value: 0, monthly_amount: 1000, day_of_month: 1, rate: 12, value_as_of: at(2026, 1, 1) }
    const v = currentValue(rd, at(2026, 3, 2)) // 1 Feb and 1 Mar
    expect(v.value).toBeCloseTo(1000 * 1.01 + 1000, 2)
    expect(v.months).toBe(2)
  })
  test('without a monthly amount the typed value is used as it is', () => {
    expect(currentValue({ type: 'gold', label: 'Gold', value: 5000, value_as_of: at(2020, 1, 1) }, at(2026, 1, 1)))
      .toEqual({ value: 5000, added: 0, months: 0, estimated: false })
  })
  test('older rows with no value_as_of count from their last update', () => {
    const old = { type: 'fd_rd', label: 'RD', value: 1000, monthly_amount: 100, day_of_month: 1, updated_at: at(2026, 1, 15) }
    expect(currentValue(old, at(2026, 3, 15)).value).toBe(1200)
  })
  test('bad numbers count as nothing and never throw', () => {
    expect(currentValue({ value: NaN, monthly_amount: NaN }, Date.now()).value).toBe(0)
    expect(currentValue(null, Date.now()).value).toBe(0)
  })
  test('totalAssets includes the growth', () => {
    expect(totalAssets([sip, { type: 'gold', label: 'g', value: 1000 }], at(2026, 4, 6))).toBe(116000)
  })
  test('checks the new fields', () => {
    const ok = { type: 'mutual_funds', label: 'SIP', value: 1, monthly_amount: 500, day_of_month: 5, rate: null }
    expect(assetProblem(ok)).toBeNull()
    expect(assetProblem({ ...ok, day_of_month: null })).toMatch(/day/)
    expect(assetProblem({ ...ok, day_of_month: 32 })).toMatch(/day/)
    expect(assetProblem({ ...ok, monthly_amount: -1 })).toMatch(/each month/)
    expect(assetProblem({ ...ok, rate: 150 })).toMatch(/rate/)
    expect(assetProblem({ ...ok, monthly_amount: null, day_of_month: null })).toBeNull()
  })
  test('which types can have a monthly amount or a rate', () => {
    expect(hasMonthly('fd_rd') && hasMonthly('mutual_funds') && !hasMonthly('gold') && !hasMonthly('vehicle')).toBe(true)
    expect(hasRate('fd_rd') && hasRate('ppf_epf_nps') && !hasRate('stocks')).toBe(true)
  })
})
