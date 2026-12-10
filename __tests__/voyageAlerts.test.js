import { stormWarningDue } from '../src/voyage/alerts'
import { checkVoyageStorm } from '../src/services/VoyageAlerts'
import { getSettings, updateSettings, DEFAULT_SETTINGS } from '../src/services/Settings'
import { loadVoyageState } from '../src/data/voyage'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('../src/services/NotificationService', () => ({ notifyAlert: jest.fn(async () => 'id') }))
jest.mock('../src/data/voyage', () => ({ loadVoyageState: jest.fn() }))

const storm = { rawSea: 'storm_warning' }
const on = { voyageSetupDone: true, alertsBudget: true, voyageGentle: false, voyageStormNotified: null }

describe('stormWarningDue', () => {
  it('is due with the plain wording', () => {
    expect(stormWarningDue({ state: storm, settings: on, periodKey: 'MONTH:1' }))
      .toEqual({ due: true, key: 'MONTH:1', title: 'Storm warning', body: "90% of this month's budget is used." })
  })
  it('uses gentle wording in gentle mode, which is the default', () => {
    const r = stormWarningDue({ state: storm, settings: { ...on, voyageGentle: true }, periodKey: 'k' })
    expect(r).toMatchObject({ due: true, title: 'Heads up', body: "90% of this period's budget is used." })
    expect(stormWarningDue({ state: storm, settings: { ...on, voyageGentle: undefined }, periodKey: 'k' }).title).toBe('Heads up')
  })
  it('waits for the set-up', () => {
    expect(stormWarningDue({ state: storm, settings: { ...on, voyageSetupDone: false }, periodKey: 'k' }).due).toBe(false)
  })
  it('respects budget alerts being off', () => {
    expect(stormWarningDue({ state: storm, settings: { ...on, alertsBudget: false }, periodKey: 'k' }).due).toBe(false)
  })
  it('tells once per period', () => {
    expect(stormWarningDue({ state: storm, settings: { ...on, voyageStormNotified: 'k' }, periodKey: 'k' }).due).toBe(false)
    expect(stormWarningDue({ state: storm, settings: { ...on, voyageStormNotified: 'old' }, periodKey: 'k' }).due).toBe(true)
  })
  it('stays quiet in every other sea', () => {
    for (const rawSea of ['calm', 'breezy', 'choppy', 'whirlpool']) {
      expect(stormWarningDue({ state: { rawSea }, settings: on, periodKey: 'k' }).due).toBe(false)
    }
  })
  it('copes with missing input', () => {
    expect(stormWarningDue().due).toBe(false)
    expect(stormWarningDue({ state: storm, settings: on }).due).toBe(false)
  })
})

describe('checkVoyageStorm', () => {
  beforeEach(async () => {
    await updateSettings({ ...DEFAULT_SETTINGS })
    loadVoyageState.mockReset()
    loadVoyageState.mockResolvedValue({ state: { rawSea: 'storm_warning', summary: { periodKey: 'MONTH:5' } } })
  })

  it('does nothing before the set-up is done', async () => {
    const notify = jest.fn()
    expect(await checkVoyageStorm({ notify })).toBe(false)
    expect(notify).not.toHaveBeenCalled()
    expect(loadVoyageState).not.toHaveBeenCalled()
  })

  it('notifies once and remembers the period', async () => {
    await updateSettings({ voyageSetupDone: true })
    const notify = jest.fn(async () => {})
    expect(await checkVoyageStorm({ notify })).toBe(true)
    expect(notify).toHaveBeenCalledWith('Heads up', "90% of this period's budget is used.")
    expect((await getSettings()).voyageStormNotified).toBe('MONTH:5')
    expect(await checkVoyageStorm({ notify })).toBe(false)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('does not remember the period when the notification fails', async () => {
    await updateSettings({ voyageSetupDone: true })
    await expect(checkVoyageStorm({ notify: jest.fn(async () => { throw new Error('no') }) })).rejects.toThrow()
    expect((await getSettings()).voyageStormNotified).toBeNull()
  })
})
