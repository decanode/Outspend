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
