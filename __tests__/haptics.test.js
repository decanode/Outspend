import * as Haptics from 'expo-haptics'
import { buzz } from '../src/services/Haptics'
import { peekSettings, DEFAULT_SETTINGS } from '../src/services/Settings'

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }))
jest.mock('../src/services/Settings', () => ({
  DEFAULT_SETTINGS: jest.requireActual('../src/services/Settings').DEFAULT_SETTINGS,
  peekSettings: jest.fn(),
}))
jest.mock('@react-native-async-storage/async-storage', () => ({}))

beforeEach(() => {
  Haptics.impactAsync.mockReset()
  peekSettings.mockReturnValue({ haptics: true })
})

test('is on by default', () => {
  expect(DEFAULT_SETTINGS.haptics).toBe(true)
})

test('taps lightly when on', () => {
  buzz()
  expect(Haptics.impactAsync).toHaveBeenCalledWith('light')
})

test('stays still when off', () => {
  peekSettings.mockReturnValue({ haptics: false })
  buzz()
  expect(Haptics.impactAsync).not.toHaveBeenCalled()
})

test('never throws', () => {
  Haptics.impactAsync.mockImplementation(() => { throw new Error('missing') })
  expect(buzz).not.toThrow()
  Haptics.impactAsync.mockReturnValue(Promise.reject(new Error('no vibrator')))
  expect(buzz).not.toThrow()
})
