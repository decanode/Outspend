import { Platform } from 'react-native'
import { ExpoSpeechRecognitionModule as native } from 'expo-speech-recognition'
import { VoiceService, canRecogniseOnDevice, ON_DEVICE_UNAVAILABLE } from '../src/services/VoiceService'

jest.mock('react-native', () => ({ Platform: { OS: 'android', Version: 34 } }))
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    supportsOnDeviceRecognition: jest.fn(),
    getSupportedLocales: jest.fn(),
    requestPermissionsAsync: jest.fn(),
    androidTriggerOfflineModelDownload: jest.fn(),
    addListener: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
  },
}))
jest.mock('../src/regions', () => ({ getRegion: () => ({ speechLang: 'en-IN' }) }))

const listeners = {}
const callbacks = () => ({ onResult: jest.fn(), onEnd: jest.fn(), onError: jest.fn() })

beforeEach(() => {
  jest.clearAllMocks()
  Platform.OS = 'android'
  Platform.Version = 34
  native.supportsOnDeviceRecognition.mockReturnValue(true)
  native.getSupportedLocales.mockResolvedValue({ locales: ['en-IN'], installedLocales: ['en_IN'] })
  native.requestPermissionsAsync.mockResolvedValue({ granted: true })
  native.addListener.mockImplementation((name, fn) => { listeners[name] = fn; return { remove: jest.fn() } })
})

const expectRefused = async () => {
  const cb = callbacks()
  expect(await new VoiceService(cb).start()).toBe(false)
  expect(cb.onError).toHaveBeenCalledWith(ON_DEVICE_UNAVAILABLE)
  expect(native.start).not.toHaveBeenCalled()
  expect(native.requestPermissionsAsync).not.toHaveBeenCalled()
  expect(native.androidTriggerOfflineModelDownload).not.toHaveBeenCalled()
}

describe('voice stays on the phone', () => {
  test('starts only with on-device recognition required', async () => {
    expect(await new VoiceService(callbacks()).start()).toBe(true)
    expect(native.start).toHaveBeenCalledWith(expect.objectContaining({ lang: 'en-IN', requiresOnDeviceRecognition: true }))
  })

  test('refuses below Android 13, where the library may use the network', async () => {
    Platform.Version = 32
    await expectRefused()
  })

  test('refuses without an on-device recogniser', async () => {
    native.supportsOnDeviceRecognition.mockReturnValue(false)
    await expectRefused()
  })

  test('refuses when the language model is not installed, without downloading it', async () => {
    native.getSupportedLocales.mockResolvedValue({ locales: ['en-IN', 'en-US'], installedLocales: ['en-US'] })
    await expectRefused()
  })

  test('refuses when the check fails', async () => {
    native.getSupportedLocales.mockRejectedValue(new Error('error_14'))
    await expectRefused()
  })

  test('refuses on iOS, where per-language on-device support cannot be verified', async () => {
    Platform.OS = 'ios'
    expect(await canRecogniseOnDevice('en-IN')).toBe(false)
  })

  test('a check that never answers counts as unavailable', async () => {
    jest.useFakeTimers()
    native.getSupportedLocales.mockReturnValue(new Promise(() => {}))
    const result = canRecogniseOnDevice('en-IN')
    jest.advanceTimersByTime(5000)
    expect(await result).toBe(false)
    jest.useRealTimers()
  })

  test('stopping while the check is running cancels the start', async () => {
    const service = new VoiceService(callbacks())
    const starting = service.start()
    service.stop()
    expect(await starting).toBe(false)
    expect(native.start).not.toHaveBeenCalled()
  })

  test('native "cannot recognise" errors use the same distinct code', async () => {
    const cb = callbacks()
    await new VoiceService(cb).start()
    listeners.error({ error: 'language-not-supported' })
    expect(cb.onError).toHaveBeenCalledWith(ON_DEVICE_UNAVAILABLE)
  })
})
