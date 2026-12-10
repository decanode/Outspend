import { database } from '../src/db'
import { rescueOptions, shouldOfferRescue } from '../src/voyage/rescue'
import { applyRescue } from '../src/data/voyage'
import { fetchBudgets } from '../src/data/budgets'
import { OVERALL } from '../src/services/Budgets'
import { getSettings, updateSettings, DEFAULT_SETTINGS } from '../src/services/Settings'
import { scaled, setRegion, formatMoney } from '../src/regions'
import { afterChange } from '../src/services/PostChange'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/PostChange', () => ({ afterChange: jest.fn(async () => {}), afterLiveCapture: jest.fn(async () => {}) }))

beforeAll(() => setRegion('IN'))
beforeEach(async () => {
  await database.write(() => database.unsafeResetDatabase())
  await updateSettings({ ...DEFAULT_SETTINGS })
  afterChange.mockClear()
})

const pot = (over = {}, inputs = {}) => ({
  available: true, spendable: 30000, left: -1500, daysLeft: 10, totalDays: 30, inputs: { basis: 'budget', basisAmount: 30000, ...inputs }, ...over,
})
const byId = (opts, id) => opts.find(o => o.id === id)

describe('rescueOptions', () => {
  it('is null when the pot is not available', () => {
    expect(rescueOptions({ available: false })).toBeNull()
    expect(rescueOptions(null)).toBeNull()
    expect(rescueOptions({ available: true, inputs: null })).toBeNull()
  })

  it('offers raise, cover and keep, rounded through scaled()', () => {
    const o = rescueOptions(pot())
    expect(o.map(x => x.id)).toEqual(['raise', 'cover', 'keep'])
    const step = scaled(500)
    expect(byId(o, 'raise').newBudget).toBe(30000 + Math.round(3000 / step) * step)
    expect(byId(o, 'raise').newBudget).toBe(33000)
    // shortfall 1500 + a quarter of an average day (250) for 10 days = 4000
    expect(byId(o, 'cover').newBudget).toBe(34000)
    expect(byId(o, 'keep').newBudget).toBe(30000)
    // 10 days left and 1500 missing: nothing to spend today; 3000 more gives 150 a day; 4000 gives 250 a day
    expect(byId(o, 'cover').detail).toBe(`Add ${formatMoney(4000)} for the days left, about ${formatMoney(250)} a day.`)
    expect(byId(o, 'raise').detail).toBe(`Add ${formatMoney(3000)}. ${formatMoney(0)} a day becomes ${formatMoney(150)} a day.`)
    expect(byId(o, 'keep').detail).toBe('The next period starts fresh.')
  })

  it('works from the salary basis too', () => {
    const o = rescueOptions(pot({ spendable: 60000, left: 0 }, { basis: 'salary', basisAmount: 80000 }))
    expect(byId(o, 'raise').newBudget).toBe(88000)
    expect(byId(o, 'keep').newBudget).toBe(80000)
  })

  it('never gives a daily allowance below the floor', () => {
    const o = rescueOptions(pot({ spendable: 3000, left: 500 }, { basisAmount: 3000 }))
    // allowance floor scaled(100) for 10 days, no shortfall, rounded up to a friendly step
    const step = scaled(500)
    const add = Math.ceil((scaled(100) * 10) / step) * step
    expect(byId(o, 'cover').newBudget).toBe(3000 + add)
    expect(byId(o, 'raise').newBudget).toBe(3000 + step)
  })
})

describe('shouldOfferRescue', () => {
  const state = { rawSea: 'whirlpool', summary: { periodKey: 'MONTH:1' } }
  it('is true only in a whirlpool that has not been dismissed', () => {
    expect(shouldOfferRescue(state, {})).toBe(true)
    expect(shouldOfferRescue(state, { voyageRescueSeen: 'MONTH:1' })).toBe(false)
    expect(shouldOfferRescue(state, { voyageRescueSeen: 'MONTH:0' })).toBe(true)
    expect(shouldOfferRescue({ ...state, rawSea: 'storm_warning' }, {})).toBe(false)
    expect(shouldOfferRescue(null, {})).toBe(false)
  })
})

describe('applyRescue', () => {
  it('saves the overall budget and updates the rest of the app', async () => {
    await applyRescue({ id: 'raise', newBudget: 33000 }, 'MONTH:1')
    const budgets = await fetchBudgets()
    expect(budgets.find(b => b.category === OVERALL).amount).toBe(33000)
    expect(afterChange).toHaveBeenCalled()
    // a raise does not hide the sheet: if the new budget runs out too, it is offered again
    expect((await getSettings()).voyageRescueSeen).toBeNull()
  })

  it('keep saves nothing but remembers the period', async () => {
    await applyRescue({ id: 'keep', newBudget: 30000 }, 'MONTH:2')
    expect(await fetchBudgets()).toHaveLength(0)
    expect(afterChange).not.toHaveBeenCalled()
    expect((await getSettings()).voyageRescueSeen).toBe('MONTH:2')
  })

  it('ignores an empty or odd option', async () => {
    await applyRescue(null)
    await applyRescue({ id: 'raise', newBudget: 0 }, 'k')
    expect(await fetchBudgets()).toHaveLength(0)
  })
})

describe('raising always helps', () => {
  it('is never smaller than what is missing, even when that is more than a tenth of the plan', () => {
    const o = rescueOptions({ available: true, spendable: 30000, left: -9000, daysLeft: 10, totalDays: 30, inputs: { basis: 'budget', basisAmount: 30000 } })
    const raise = o.find(x => x.id === 'raise')
    expect(raise.newBudget - 30000).toBeGreaterThanOrEqual(9000)
    expect(raise.detail).toContain(`${formatMoney(0)} a day becomes`)
  })

  it('never says a negative amount a day', () => {
    const o = rescueOptions({ available: true, spendable: 30000, left: -99999, daysLeft: 5, totalDays: 30, inputs: { basis: 'budget', basisAmount: 30000 } })
    for (const x of o) expect(x.detail).not.toMatch(/-/)
  })
})
