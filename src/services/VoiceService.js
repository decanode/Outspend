import { Platform } from 'react-native'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'
import { getRegion } from '../regions'

/** onError code when speech cannot be recognised on this phone without sending audio away. */
export const ON_DEVICE_UNAVAILABLE = 'on-device-unavailable'

// Below Android 13 the library ignores requiresOnDeviceRecognition and uses the default
// recogniser, with "prefer offline" only as a hint. That may use the network, so we refuse.
const MIN_ANDROID_API = 33
const CHECK_TIMEOUT_MS = 5000

/** iPhone cannot guarantee on-device recognition (see below), so the microphone is not offered there. */
export const VOICE_SUPPORTED = Platform.OS !== 'ios'

// Native errors that mean the on-device recogniser cannot do the job.
const UNAVAILABLE_ERRORS = ['language-not-supported', 'service-not-allowed']

const normaliseTag = (tag) => String(tag).replace(/_/g, '-').toLowerCase()

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timeout')), ms)
  promise.then(
    (value) => { clearTimeout(timer); resolve(value) },
    (error) => { clearTimeout(timer); reject(error) }
  )
})

/**
 * True only when we can prove recognition of `lang` stays on the phone. Any doubt means false.
 * Only asks what is installed: it never starts a language model download.
 * iOS is always false: the library silently falls back to Apple's servers when the chosen
 * language has no on-device support, and offers no way to check that per language.
 */
export const canRecogniseOnDevice = async (lang) => {
  try {
    if (Platform.OS !== 'android' || Platform.Version < MIN_ANDROID_API) return false
    if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return false
    const { installedLocales } = await withTimeout(ExpoSpeechRecognitionModule.getSupportedLocales({}), CHECK_TIMEOUT_MS)
    return (installedLocales || []).some(l => normaliseTag(l) === normaliseTag(lang))
  } catch {
    return false
  }
}

/**
 * Thin wrapper over expo-speech-recognition for one-shot expense dictation.
 * Audio never leaves the phone: it only starts with on-device recognition.
 * Callbacks: onResult(transcript), onEnd(), onError(code).
 */
export class VoiceService {
  constructor({ onResult, onEnd, onError }) {
    this.onResult = onResult
    this.onEnd = onEnd
    this.onError = onError
    this.subs = []
    this.session = 0 // bumped by stop/destroy so a start still being checked is dropped
  }

  async start() {
    const session = ++this.session
    const lang = getRegion().speechLang
    const available = await canRecogniseOnDevice(lang)
    if (session !== this.session) return false
    if (!available) {
      if (this.onError) this.onError(ON_DEVICE_UNAVAILABLE)
      return false
    }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    if (session !== this.session) return false
    if (!perm.granted) {
      if (this.onError) this.onError('not-allowed')
      return false
    }
    this.clearListeners()
    this.subs.push(
      ExpoSpeechRecognitionModule.addListener('result', (event) => {
        const transcript = event.results && event.results[0] && event.results[0].transcript
        if (event.isFinal && transcript && this.onResult) this.onResult(transcript)
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => {
        if (this.onEnd) this.onEnd()
      }),
      ExpoSpeechRecognitionModule.addListener('error', (event) => {
        if (this.onError) this.onError(UNAVAILABLE_ERRORS.includes(event.error) ? ON_DEVICE_UNAVAILABLE : event.error)
      })
    )
    ExpoSpeechRecognitionModule.start({ lang, interimResults: false, maxAlternatives: 1, requiresOnDeviceRecognition: true })
    return true
  }

  stop() {
    this.session++
    try { ExpoSpeechRecognitionModule.stop() } catch (e) { console.error(e) }
  }

  clearListeners() {
    this.subs.forEach(s => s.remove())
    this.subs = []
  }

  destroy() {
    this.session++
    this.clearListeners()
    try { ExpoSpeechRecognitionModule.abort() } catch { /* not running */ }
  }
}
