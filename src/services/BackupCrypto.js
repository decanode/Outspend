import { gcm } from '@noble/ciphers/aes.js'
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js'
import { sha256 } from '@noble/hashes/sha2.js'

// AES-256-GCM with a key derived from the user's passphrase (PBKDF2-SHA256).
// The salt, IV and iteration count travel with the file; the passphrase never does.
export const BACKUP_VERSION = 1
export const DEFAULT_ITERATIONS = 100000
// The count is read from an untrusted file: without a ceiling a crafted one could hang the app.
const MAX_ITERATIONS = 2000000
const validIterations = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_ITERATIONS

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// Both codecs work in blocks: receipt photos are megabytes and Hermes has no JIT.
const ENCODE = Array.from(B64, c => c.charCodeAt(0))
const DECODE = new Uint8Array(128)
ENCODE.forEach((code, i) => { DECODE[code] = i })
const BLOCK = 8192 // characters per chunk, a multiple of 4

export const toBase64 = (bytes) => {
  const parts = []
  const codes = new Array(BLOCK)
  let n = 0
  for (let i = 0; i < bytes.length; i += 3) {
    const v = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0)
    codes[n++] = ENCODE[(v >> 18) & 63]
    codes[n++] = ENCODE[(v >> 12) & 63]
    codes[n++] = i + 1 < bytes.length ? ENCODE[(v >> 6) & 63] : 61 // '='
    codes[n++] = i + 2 < bytes.length ? ENCODE[v & 63] : 61
    if (n === BLOCK) { parts.push(String.fromCharCode.apply(null, codes)); n = 0 }
  }
  if (n) parts.push(String.fromCharCode.apply(null, codes.slice(0, n)))
  return parts.join('')
}

export const fromBase64 = (str) => {
  let end = str.length
  while (end > 0 && str[end - 1] === '=') end--
  const out = new Uint8Array(Math.floor((end * 3) / 4))
  const at = (i) => (i < end ? DECODE[str.charCodeAt(i) & 127] : 0)
  for (let i = 0, o = 0; i < end; i += 4) {
    const v = (at(i) << 18) | (at(i + 1) << 12) | (at(i + 2) << 6) | at(i + 3)
    if (o < out.length) out[o++] = (v >> 16) & 255
    if (o < out.length) out[o++] = (v >> 8) & 255
    if (o < out.length) out[o++] = v & 255
  }
  return out
}

// Optional faster implementation of the three heavy steps (set by the app on Android, see native/BackupCrypto.js).
// Same algorithms, so files are identical either way. If it ever fails, the JavaScript version below is used.
let backend = null
let verified = null
export const setCryptoBackend = (b) => { backend = b; verified = null }

const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i])
// A wrong key would make a backup that cannot be opened, so the native version is checked against the JS one
// (known PBKDF2 test vector, and a round trip both ways) before its first use. If anything differs it is switched off.
const checkBackend = async () => {
  const enc = (t) => new TextEncoder().encode(t)
  const key = await backend.pbkdf2(enc('password'), enc('salt'), 2)
  const expected = Uint8Array.from('ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43'.match(/../g), h => parseInt(h, 16))
  if (!same(key, expected)) return false
  const nonce = new Uint8Array(12).fill(7), aad = enc('aad'), plain = enc('Outspend self-test')
  const sealed = await backend.seal(key, nonce, aad, plain)
  if (!same(gcm(key, nonce, aad).decrypt(sealed), plain)) return false
  return same(await backend.open(key, nonce, aad, gcm(key, nonce, aad).encrypt(plain)), plain)
}
const nativeReady = async () => {
  if (!backend) return false
  if (verified === null) verified = checkBackend().catch(() => false).then((ok) => { if (!ok) { console.error('Native crypto did not match; using JavaScript'); backend = null } return ok })
  return verified
}

const jsDerive = (password, salt, iterations) => pbkdf2Async(sha256, password, salt, { c: iterations, dkLen: 32 })
const deriveKey = async (passphrase, salt, iterations) => {
  const password = new TextEncoder().encode(passphrase)
  if (await nativeReady()) {
    try { return await backend.pbkdf2(password, salt, iterations) } catch (e) { console.error('Native key derivation failed', e) }
  }
  return jsDerive(password, salt, iterations)
}

/**
 * @param {string} plain text to protect
 * @param {string} passphrase
 * @param {{ randomBytes: (n:number)=>Uint8Array, iterations?: number }} opts
 */
export const encryptText = async (plain, passphrase, { randomBytes, iterations = DEFAULT_ITERATIONS }) => {
  if (!passphrase) throw new Error('A passphrase is required')
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = await deriveKey(passphrase, salt, iterations)
  const data = gcm(key, iv).encrypt(new TextEncoder().encode(plain))
  return JSON.stringify({
    app: 'Outspend', v: BACKUP_VERSION, kdf: 'pbkdf2-sha256', iter: iterations,
    salt: toBase64(salt), iv: toBase64(iv), data: toBase64(data),
  })
}

export class BackupError extends Error {}

export const decryptText = async (blob, passphrase) => {
  let file
  try {
    file = JSON.parse(blob)
  } catch {
    throw new BackupError('This is not an Outspend backup file.')
  }
  if (!file || file.app !== 'Outspend' || !file.data || !file.salt || !file.iv) throw new BackupError('This is not an Outspend backup file.')
  if (file.v !== BACKUP_VERSION) throw new BackupError('This backup was made by a newer version of the app.')
  if (!validIterations(file.iter)) throw new BackupError('The backup is damaged.')
  try {
    const key = await deriveKey(passphrase || '', fromBase64(file.salt), file.iter)
    const plain = gcm(key, fromBase64(file.iv)).decrypt(fromBase64(file.data))
    return new TextDecoder().decode(plain)
  } catch {
    throw new BackupError('Wrong passphrase, or the file is damaged.')
  }
}

// Version 2: a binary file of separately encrypted records (layout in BackupArchive.js).
// Each backup has a fresh salt, so a fresh key; the record index is then a unique nonce.
export const ARCHIVE_VERSION = 2
export const TAG_BYTES = 16

const recordNonce = (index) => {
  const nonce = new Uint8Array(12)
  new DataView(nonce.buffer).setUint32(8, index)
  return nonce
}

// Everything that must not change is authenticated with every record, so records cannot be
// dropped, reordered or moved to another file, and the header cannot be edited.
const recordAad = (h, index) => new TextEncoder().encode(JSON.stringify([h.app, h.v, h.kdf, h.iter, h.salt, h.fileId, index, h.count]))
const recordCipher = (key, h, index) => gcm(key, recordNonce(index), recordAad(h, index))

export const createArchiveHeader = ({ count, randomBytes, iterations = DEFAULT_ITERATIONS }) => ({
  app: 'Outspend', v: ARCHIVE_VERSION, kdf: 'pbkdf2-sha256', iter: iterations,
  salt: toBase64(randomBytes(16)), fileId: toBase64(randomBytes(16)), count,
})

/** Check an untrusted header before spending time or memory on it. */
export const checkArchiveHeader = (h, maxCount) => {
  if (!h || h.app !== 'Outspend') throw new BackupError('This is not an Outspend backup file.')
  if (h.v !== ARCHIVE_VERSION) throw new BackupError('This backup was made by a newer version of the app.')
  const ok = h.kdf === 'pbkdf2-sha256'
    && validIterations(h.iter)
    && Number.isInteger(h.count) && h.count >= 1 && h.count <= maxCount
    && typeof h.salt === 'string' && h.salt.length <= 32 && fromBase64(h.salt).length === 16
    && typeof h.fileId === 'string' && h.fileId.length <= 32 && fromBase64(h.fileId).length === 16
  if (!ok) throw new BackupError('The backup is damaged.')
  return h
}

export const deriveArchiveKey = (passphrase, header) => deriveKey(passphrase || '', fromBase64(header.salt), header.iter)

export const sealRecord = async (key, header, index, bytes) => {
  if (await nativeReady()) {
    try { return await backend.seal(key, recordNonce(index), recordAad(header, index), bytes) } catch (e) { console.error('Native encryption failed', e) }
  }
  return recordCipher(key, header, index).encrypt(bytes)
}

export const openRecord = async (key, header, index, bytes) => {
  // A native failure is not trusted as "wrong passphrase": the JS version decides.
  if (await nativeReady()) {
    try { return await backend.open(key, recordNonce(index), recordAad(header, index), bytes) } catch { /* fall through */ }
  }
  try {
    return recordCipher(key, header, index).decrypt(bytes)
  } catch {
    throw new BackupError('Wrong passphrase, or the file is damaged.')
  }
}
