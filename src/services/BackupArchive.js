import {
  BackupError, TAG_BYTES, DEFAULT_ITERATIONS, toBase64, decryptText,
  createArchiveHeader, checkArchiveHeader, deriveArchiveKey, sealRecord, openRecord,
} from './BackupCrypto'

/**
 * Backup files with receipt photos. Pure logic: all file access goes through `fs`:
 *   size(path) -> bytes or null if absent      readRange(path, offset, length) -> Uint8Array
 *   readBytes(path) -> Uint8Array              readText(path) -> string
 *   writeBytes / appendBytes(path, bytes)      writeText(path, string)
 *   mkdir(path), move(from, to), remove(path)  (remove takes folders too; absent is fine)
 *
 * Version 2 layout: MAGIC, u32 header length, header JSON, then header.count records,
 * each u32 length + AES-GCM ciphertext. Records 0..count-2 are one photo each; the last
 * is the data (tables, settings, photo list). Integers are big-endian.
 * Only one photo is in memory at a time.
 */
export const MAGIC = 'OUTSPEND2\n'
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024 // larger photos are left out and counted
export const MAX_PHOTOS = 5000
export const MAX_DATA_BYTES = 64 * 1024 * 1024
export const MAX_HEADER_BYTES = 1024
export const MAX_V1_BYTES = 150 * 1024 * 1024

const PHOTO_EXT = ['jpg', 'jpeg', 'png', 'heic', 'webp', 'dng']
const SAFE_NAME = new RegExp(`^[A-Za-z0-9_-]{1,100}\\.(${PHOTO_EXT.join('|')})$`, 'i')
const JOURNAL = 'journal.json'

const damaged = () => new BackupError('The backup is damaged.')

/** The file name at the end of a stored receipt path, or null if it is not a plain photo name. */
export const receiptName = (path) => {
  if (typeof path !== 'string') return null
  const name = path.split(/[\\/]/).pop()
  return SAFE_NAME.test(name) ? name : null
}

const receiptRefs = (data) => [...new Set((data.tables.transactions || []).map(r => r.receipt_path).filter(Boolean))]

const u32 = (n) => {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, n)
  return out
}
const readU32 = (b) => new DataView(b.buffer, b.byteOffset, 4).getUint32(0)

const join = (...arrays) => {
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0))
  let o = 0
  for (const a of arrays) { out.set(a, o); o += a.length }
  return out
}

const ascii = (s) => Uint8Array.from(s, c => c.charCodeAt(0))

/**
 * Write an encrypted backup of `data` and its receipt photos to `outPath`.
 * Photos are only ever read from `receiptsDir`. A missing or oversized photo is
 * counted, not fatal. A failed backup leaves no file behind.
 */
export const writeArchive = async ({ data, passphrase, outPath, receiptsDir, fs, randomBytes, iterations = DEFAULT_ITERATIONS }) => {
  const planned = [], skipped = [], missing = []
  for (const ref of receiptRefs(data)) {
    const name = receiptName(ref)
    const size = name ? await fs.size(`${receiptsDir}/${name}`) : null
    if (!size) missing.push(ref)
    else if (size > MAX_PHOTO_BYTES || planned.length >= MAX_PHOTOS) skipped.push(ref)
    else planned.push({ ref, path: `${receiptsDir}/${name}` })
  }

  const header = createArchiveHeader({ count: planned.length + 1, randomBytes, iterations })
  const key = await deriveArchiveKey(passphrase, header)
  const frame = async (index, plain) => {
    const sealed = await sealRecord(key, header, index, plain)
    return join(u32(sealed.length), sealed)
  }

  try {
    const headerBytes = ascii(JSON.stringify(header))
    await fs.writeBytes(outPath, join(ascii(MAGIC), u32(headerBytes.length), headerBytes))
    const photos = []
    let included = 0
    for (let i = 0; i < planned.length; i++) {
      const { ref, path } = planned[i]
      let bytes = new Uint8Array(0)
      try { bytes = await fs.readBytes(path) } catch { /* counted as missing below */ }
      // The record count is already fixed, so an unusable photo becomes an empty record.
      if (bytes.length > MAX_PHOTO_BYTES) { bytes = new Uint8Array(0); skipped.push(ref) }
      else if (!bytes.length) missing.push(ref)
      else included++
      photos.push({ ref, size: bytes.length })
      await fs.appendBytes(outPath, await frame(i, bytes))
    }
    const plain = new TextEncoder().encode(JSON.stringify({ ...data, photos, skipped, missing }))
    if (plain.length > MAX_DATA_BYTES) throw new BackupError('There is too much data to fit in one backup.')
    await fs.appendBytes(outPath, await frame(planned.length, plain))
    return { photos: included, skippedPhotos: skipped.length, missingPhotos: missing.length }
  } catch (e) {
    await fs.remove(outPath).catch(() => {})
    throw e
  }
}

const isArchive = async (fs, path, size) =>
  size >= MAGIC.length && toBase64(await fs.readRange(path, 0, MAGIC.length)) === toBase64(ascii(MAGIC))

/** Read a version 2 file, putting every photo into `stagingDir`. Throws unless all of it is good. */
const readArchive = async ({ fs, path, size, passphrase, stagingDir, validate }) => {
  // Every length is checked against its limit and the file size before anything is read.
  let offset = MAGIC.length
  const take = async (length) => {
    if (offset + length > size) throw damaged()
    const bytes = await fs.readRange(path, offset, length)
    if (bytes.length !== length) throw damaged()
    offset += length
    return bytes
  }
  const headerLength = readU32(await take(4))
  if (headerLength < 2 || headerLength > MAX_HEADER_BYTES) throw damaged()
  let header
  try {
    header = JSON.parse(String.fromCharCode(...await take(headerLength)))
  } catch {
    throw damaged()
  }
  checkArchiveHeader(header, MAX_PHOTOS + 1)

  const records = []
  for (let i = 0; i < header.count; i++) {
    const length = readU32(await take(4))
    const max = (i === header.count - 1 ? MAX_DATA_BYTES : MAX_PHOTO_BYTES) + TAG_BYTES
    if (length < TAG_BYTES || length > max || offset + length > size) throw damaged()
    records.push({ offset, length })
    offset += length
  }
  if (offset !== size) throw damaged()

  const key = await deriveArchiveKey(passphrase, header)
  const open = async (i) => await openRecord(key, header, i, await fs.readRange(path, records[i].offset, records[i].length))

  // The data record first: it catches a wrong passphrase before any photo work.
  let data
  const plain = await open(header.count - 1)
  try {
    data = JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw damaged()
  }
  validate(data)
  const { photos, skipped } = data
  if (!Array.isArray(photos) || !Array.isArray(skipped) || photos.length !== header.count - 1
    || photos.some(p => !p || typeof p.ref !== 'string' || !Number.isInteger(p.size))) throw damaged()

  const staged = new Map() // stored receipt_path -> staged file
  for (let i = 0; i < photos.length; i++) {
    const bytes = await open(i)
    if (bytes.length !== photos[i].size) throw damaged()
    if (!bytes.length) continue
    const file = `${stagingDir}/${i}.part`
    await fs.writeBytes(file, bytes)
    staged.set(photos[i].ref, file)
  }
  return { data, staged, tooLarge: new Set(skipped) }
}

const readVersion1 = async ({ fs, path, size, passphrase, validate }) => {
  if (size > MAX_V1_BYTES) throw new BackupError('This is not an Outspend backup file.')
  const data = JSON.parse(await decryptText(await fs.readText(path), passphrase))
  validate(data)
  return { data, staged: new Map(), tooLarge: new Set() }
}

/**
 * Delete the journalled photos that no current row uses, then the staging folder.
 * The same rule works after success (old photos go), after failure (new ones go) and
 * after the app was killed part way. If the rows cannot be read, nothing is deleted.
 */
export const cleanupRestore = async ({ fs, receiptsDir, stagingDir, currentReceiptPaths }) => {
  const journal = `${stagingDir}/${JOURNAL}`
  if (await fs.size(journal) !== null) {
    let names = []
    try { names = JSON.parse(await fs.readText(journal)) } catch { /* half written: nothing had moved yet */ }
    const used = new Set((await currentReceiptPaths()).map(receiptName))
    for (const name of Array.isArray(names) ? names : []) {
      if (receiptName(name) === name && !used.has(name)) await fs.remove(`${receiptsDir}/${name}`)
    }
  }
  await fs.remove(stagingDir)
}

/**
 * Restore a version 1 or 2 backup file. Nothing on the phone changes until the whole file
 * has been read and checked, and old photos are kept until `replaceData` has succeeded.
 * File names inside the backup are never used: restored photos get names made here.
 * `replaceData(data)` must replace all rows or none.
 */
export const restoreArchive = async ({
  fs, path, passphrase, receiptsDir, stagingDir, toUri, randomBytes, validate, currentReceiptPaths, replaceData,
}) => {
  const cleanup = () => cleanupRestore({ fs, receiptsDir, stagingDir, currentReceiptPaths })
  await cleanup()
  let result
  try {
    await fs.mkdir(stagingDir)
    const size = await fs.size(path)
    if (!size) throw new BackupError('This is not an Outspend backup file.')
    const read = await isArchive(fs, path, size) ? readArchive : readVersion1
    const { data, staged, tooLarge } = await read({ fs, path, size, passphrase, stagingDir, validate })

    const token = Array.from(randomBytes(8), b => b.toString(16).padStart(2, '0')).join('')
    const targets = new Map() // stored receipt_path -> path to use on this phone
    const moves = []
    const unavailable = { skippedPhotos: 0, missingPhotos: 0 }
    for (const ref of receiptRefs(data)) {
      const original = receiptName(ref)
      if (staged.has(ref)) {
        const ext = original ? original.split('.').pop().toLowerCase() : 'jpg'
        const name = `receipt_restored_${token}_${moves.length}.${ext}`
        moves.push({ from: staged.get(ref), name })
        targets.set(ref, toUri(`${receiptsDir}/${name}`))
      } else if (original && await fs.size(`${receiptsDir}/${original}`) !== null) {
        targets.set(ref, toUri(`${receiptsDir}/${original}`)) // this phone still has the photo
      } else {
        targets.set(ref, null)
        unavailable[tooLarge.has(ref) ? 'skippedPhotos' : 'missingPhotos']++
      }
    }
    const restored = {
      ...data,
      tables: {
        ...data.tables,
        transactions: (data.tables.transactions || []).map(r =>
          (r.receipt_path ? { ...r, receipt_path: targets.get(r.receipt_path) } : r)),
      },
    }

    const before = (await currentReceiptPaths()).map(receiptName).filter(Boolean)
    await fs.writeText(`${stagingDir}/${JOURNAL}`, JSON.stringify([...before, ...moves.map(m => m.name)]))
    await fs.mkdir(receiptsDir)
    for (const m of moves) await fs.move(m.from, `${receiptsDir}/${m.name}`)

    const counts = await replaceData(restored)
    result = { data: restored, counts: { ...counts, photos: moves.length, ...unavailable } }
  } catch (e) {
    await cleanup().catch(() => {}) // the journal stays for the next start if this fails
    throw e
  }
  await cleanup().catch(() => {}) // the restore has happened; leftovers are retried next start
  return result
}

/** One or two sentences about receipt photos, for the "done" message. */
export const photoSummary = ({ photos = 0, skippedPhotos = 0, missingPhotos = 0 }, verb = 'included') => {
  const count = (n) => `${n} receipt photo${n === 1 ? '' : 's'}`
  let text = `${count(photos)} ${verb}.`
  if (skippedPhotos) text += ` ${count(skippedPhotos)} left out as too large.`
  if (missingPhotos) text += ` ${count(missingPhotos)} could not be found.`
  return text
}
