import { NativeModules, Platform } from 'react-native'
import { toBase64, fromBase64 } from '../services/BackupCrypto'

const { BackupCryptoModule: native } = NativeModules

/**
 * Android: the backup's key derivation and encryption run in the phone's own crypto (see BackupCryptoModule.kt).
 * The JavaScript engine has no JIT, so the same work in JS takes many seconds. Null elsewhere: JS is used.
 */
export const nativeCryptoBackend = Platform.OS === 'android' && native ? {
  pbkdf2: async (passwordBytes, saltBytes, iterations) =>
    fromBase64(await native.pbkdf2(toBase64(passwordBytes), toBase64(saltBytes), iterations)),
  seal: async (key, nonce, aad, bytes) =>
    fromBase64(await native.seal(toBase64(key), toBase64(nonce), toBase64(aad), toBase64(bytes))),
  open: async (key, nonce, aad, bytes) =>
    fromBase64(await native.open(toBase64(key), toBase64(nonce), toBase64(aad), toBase64(bytes))),
} : null
