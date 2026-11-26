import { randomBytes } from '@noble/hashes/utils.js'
import { database } from '../src/db'
import { buildBackupObject, restoreBackupObject, validateBackup, backupSettings, currentReceiptPaths } from '../src/services/Backup'
import {
  writeArchive, restoreArchive, cleanupRestore, receiptName, photoSummary,
  MAGIC, MAX_PHOTO_BYTES, MAX_HEADER_BYTES,
} from '../src/services/BackupArchive'
import { encryptText, toBase64, fromBase64 } from '../src/services/BackupCrypto'
import { createTransaction, wipeAllData } from '../src/data/transactions'
import { createGoal } from '../src/data/goals'

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))

const DIR = '/app/receipts'
const STAGING = '/app/receipts_restore'
const FILE = '/cache/x.outspend'
const PASS = 'correct horse'

const memoryFs = () => {
  const files = new Map()
  const get = (p) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) }
  const text = (s) => new TextEncoder().encode(s)
  return {
    files,
    size: async (p) => (files.has(p) ? files.get(p).length : null),
    readRange: async (p, o, n) => get(p).slice(o, o + n),
    readBytes: async (p) => get(p).slice(),
    readText: async (p) => new TextDecoder().decode(get(p)),
    writeBytes: async (p, b) => { files.set(p, Uint8Array.from(b)) },
    appendBytes: async (p, b) => { files.set(p, Uint8Array.from([...get(p), ...b])) },
    writeText: async (p, s) => { files.set(p, text(s)) },
    mkdir: async () => {},
    move: async (a, b) => { files.set(b, get(a)); files.delete(a) },
    remove: async (p) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k) },
  }
}

const photo = (fill, length = 100) => new Uint8Array(length).fill(fill)
const uri = (name) => `file://${DIR}/${name}`
const filesIn = (fs, dir) => [...fs.files.keys()].filter(k => k.startsWith(`${dir}/`)).sort()

const write = (fs, data, extra = {}) =>
  writeArchive({ data, passphrase: PASS, outPath: FILE, receiptsDir: DIR, fs, randomBytes, iterations: 2, ...extra })

const restore = (fs, extra = {}) => restoreArchive({
  fs, path: FILE, passphrase: PASS, receiptsDir: DIR, stagingDir: STAGING, toUri: (p) => `file://${p}`,
  randomBytes, validate: validateBackup, currentReceiptPaths, replaceData: restoreBackupObject, ...extra,
})

const rows = () => database.collections.get('transactions').query().fetch()
const spend = (merchant, receipt_path) => createTransaction({ amount: 10, merchant, type: 'DEBIT', receipt_path })
const withReceipt = async (merchant, name) => {
  const tx = await spend(merchant)
  await database.write(() => tx.update(t => { t.receipt_path = uri(name) }))
  return tx
}
const state = async () => (await rows()).map(t => [t.merchant, t.receipt_path]).sort()

beforeEach(async () => { await wipeAllData() })

/** Split a version 2 file into its header bytes and record frames. */
const split = (bytes) => {
  const u32 = (o) => new DataView(bytes.buffer, bytes.byteOffset + o, 4).getUint32(0)
  let o = MAGIC.length + 4 + u32(MAGIC.length)
  const head = bytes.slice(0, o)
  const records = []
  while (o < bytes.length) {
    const n = 4 + u32(o)
    records.push(bytes.slice(o, o + n))
    o += n
  }
  return { head, records }
}
const glue = (...parts) => Uint8Array.from(parts.flatMap(p => [...p]))

/** A phone with one receipt photo, a backup of two other photos in FILE. */
const scenario = async () => {
  const fs = memoryFs()
  fs.files.set(`${DIR}/receipt_1.jpg`, photo(1))
  fs.files.set(`${DIR}/receipt_2.png`, photo(2, 200))
  await withReceipt('backed up one', 'receipt_1.jpg')
  await withReceipt('backed up two', 'receipt_2.png')
  await write(fs, await buildBackupObject())
  await wipeAllData()
  fs.files.delete(`${DIR}/receipt_1.jpg`)
  fs.files.delete(`${DIR}/receipt_2.png`)
  await withReceipt('current', 'receipt_9.jpg')
  fs.files.set(`${DIR}/receipt_9.jpg`, photo(9))
  return fs
}

const expectUntouched = async (fs) => {
  expect(await state()).toEqual([['current', uri('receipt_9.jpg')]])
  expect(filesIn(fs, DIR)).toEqual([`${DIR}/receipt_9.jpg`])
  expect(filesIn(fs, STAGING)).toEqual([])
}

describe('backup with receipt photos', () => {
  test('photos come back on a new phone under new names, and receipt_path is rewritten', async () => {
    const fs = await scenario()
    expect(new TextDecoder().decode(fs.files.get(FILE))).not.toContain('backed up')
    const { counts } = await restore(fs)
    expect(counts).toMatchObject({ transactions: 2, photos: 2, skippedPhotos: 0, missingPhotos: 0 })
    const after = await rows()
    for (const [merchant, ext, bytes] of [['backed up one', 'jpg', photo(1)], ['backed up two', 'png', photo(2, 200)]]) {
      const path = after.find(t => t.merchant === merchant).receipt_path
      expect(path).toMatch(new RegExp(`^file://${DIR}/receipt_restored_[0-9a-f]{16}_\\d\\.${ext}$`))
      expect(fs.files.get(path.slice(7))).toEqual(bytes)
    }
    // the replaced photo goes only now, and nothing is left in staging
    expect(filesIn(fs, DIR)).toHaveLength(2)
    expect(filesIn(fs, STAGING)).toEqual([])
  })

  test('missing and oversized photos do not fail the backup and are counted', async () => {
    const fs = memoryFs()
    fs.files.set(`${DIR}/receipt_1.jpg`, photo(1))
    fs.files.set(`${DIR}/receipt_big.jpg`, photo(0, MAX_PHOTO_BYTES + 1))
    fs.files.set(`${DIR}/receipt_bad.jpg`, photo(3))
    await withReceipt('ok', 'receipt_1.jpg')
    await withReceipt('gone', 'receipt_gone.jpg')
    await withReceipt('big', 'receipt_big.jpg')
    await withReceipt('unreadable', 'receipt_bad.jpg')
    const readBytes = fs.readBytes
    fs.readBytes = async (p) => { if (p.endsWith('bad.jpg')) throw new Error('io'); return readBytes(p) }
    expect(await write(fs, await buildBackupObject())).toEqual({ photos: 1, skippedPhotos: 1, missingPhotos: 2 })

    await wipeAllData()
    for (const k of filesIn(fs, DIR)) fs.files.delete(k)
    const { counts } = await restore(fs)
    expect(counts).toMatchObject({ transactions: 4, photos: 1, skippedPhotos: 1, missingPhotos: 2 })
    expect((await rows()).filter(t => t.receipt_path === null)).toHaveLength(3)
  })

  test('a photo that was left out keeps working on the phone that still has it', async () => {
    const fs = memoryFs()
    fs.files.set(`${DIR}/receipt_big.jpg`, photo(0, MAX_PHOTO_BYTES + 1))
    await withReceipt('big', 'receipt_big.jpg')
    await write(fs, await buildBackupObject())
    const { counts } = await restore(fs)
    expect(counts).toMatchObject({ photos: 0, skippedPhotos: 0, missingPhotos: 0 })
    expect(await state()).toEqual([['big', uri('receipt_big.jpg')]])
    expect(fs.files.has(`${DIR}/receipt_big.jpg`)).toBe(true)
  })

  test('only files in the receipts folder are read, and names from the backup never choose where to write', async () => {
    const fs = memoryFs()
    fs.files.set('/app/databases/secret.db', photo(7))
    fs.files.set(`${DIR}/receipt_1.jpg`, photo(1))
    await withReceipt('traversal', '../databases/secret.db')
    await withReceipt('ok', 'receipt_1.jpg')
    const data = await buildBackupObject()
    expect(await write(fs, data)).toMatchObject({ photos: 1, missingPhotos: 1 })

    // a hand-made backup whose photo list points outside the folder
    const evil = 'file:///app/receipts/../../databases/outspend.db'
    data.tables.transactions.forEach(t => { if (t.merchant === 'ok') t.receipt_path = evil })
    await write(fs, data)
    await restore(fs)
    expect((await rows()).every(t => t.receipt_path === null)).toBe(true)

    for (const bad of ['../x.jpg/..', 'a/..', 'x.db', '.jpg', 'a b.jpg', null]) expect(receiptName(bad)).toBeNull()
    expect(receiptName('file:///a/receipts/receipt_12.JPG')).toBe('receipt_12.JPG')
  })

  test('restored files stay inside the receipts folder even for a hostile stored path', async () => {
    const fs = memoryFs()
    fs.files.set(`${DIR}/evil.jpg`, photo(4))
    const tx = await spend('hostile')
    await database.write(() => tx.update(t => { t.receipt_path = '../../../etc/evil.jpg' }))
    await write(fs, await buildBackupObject())
    await wipeAllData()
    fs.files.delete(`${DIR}/evil.jpg`)
    const written = []
    const move = fs.move
    fs.move = async (a, b) => { written.push(b); return move(a, b) }
    await restore(fs)
    expect(written).toHaveLength(1)
    expect(written[0]).toMatch(new RegExp(`^${DIR}/receipt_restored_[0-9a-f]{16}_0\\.jpg$`))
  })
})

describe('restore is all or nothing', () => {
  test('a wrong passphrase changes nothing', async () => {
    const fs = await scenario()
    await expect(restore(fs, { passphrase: 'wrong' })).rejects.toThrow(/Wrong passphrase/)
    await expectUntouched(fs)
  })

  test('truncated, extended, reordered, spliced and edited files are all refused', async () => {
    const fs = await scenario()
    const good = fs.files.get(FILE)
    const { head, records: [a, b, data] } = split(good)
    // a second backup of the same photos under the same passphrase: records must not mix
    const other = memoryFs()
    other.files.set(`${DIR}/receipt_1.jpg`, photo(1))
    other.files.set(`${DIR}/receipt_2.png`, photo(2, 200))
    await write(other, { format: 'outspend-backup', version: 1, tables: { transactions: [{ id: 'a', receipt_path: uri('receipt_1.jpg') }, { id: 'b', receipt_path: uri('receipt_2.png') }] } })
    const [foreign] = split(other.files.get(FILE)).records

    const editedHeader = fromBase64(toBase64(head))
    const at = new TextDecoder().decode(editedHeader).indexOf('"iter":2') + 7
    editedHeader[at] = '3'.charCodeAt(0)
    const flipped = good.slice()
    flipped[flipped.length - 1] ^= 1

    const bad = {
      truncated: good.slice(0, -20),
      droppedRecord: glue(head, a, data),
      trailing: glue(good, a),
      reordered: glue(head, b, a, data),
      spliced: glue(head, foreign, b, data),
      editedHeader: glue(editedHeader, a, b, data),
      flippedByte: flipped,
      hugeRecordLength: glue(head, [255, 255, 255, 255], a.slice(4)),
      hugeHeaderLength: glue(good.slice(0, MAGIC.length), [0, 0, (MAX_HEADER_BYTES + 1) >> 8, (MAX_HEADER_BYTES + 1) & 255], good.slice(MAGIC.length + 4)),
      onlyMagic: good.slice(0, MAGIC.length),
    }
    for (const [name, bytes] of Object.entries(bad)) {
      fs.files.set(FILE, bytes)
      await expect(restore(fs).then(() => name)).rejects.toThrow(/damaged/)
      await expectUntouched(fs)
    }
  })

  test('a failure while inserting keeps the old rows and photos, and removes the new photos', async () => {
    const fs = await scenario()
    await createGoal({ name: 'Keep', target_amount: 1, target_date: 1 })
    const batch = jest.spyOn(database.adapter, 'batch').mockRejectedValueOnce(new Error('disk full'))
    const reset = jest.spyOn(database, 'unsafeResetDatabase')
    await expect(restore(fs)).rejects.toThrow('disk full')
    expect(batch).toHaveBeenCalledTimes(1) // everything goes in the one transaction
    expect(reset).not.toHaveBeenCalled()
    batch.mockRestore()
    reset.mockRestore()
    await expectUntouched(fs)
    expect(await database.collections.get('goals').query().fetch()).toHaveLength(1)
  })

  test('rows changed in place are put back when the insert fails', async () => {
    const tx = await spend('before')
    const data = JSON.parse(JSON.stringify(await buildBackupObject()))
    data.tables.transactions[0].merchant = 'from backup'
    const batch = jest.spyOn(database.adapter, 'batch').mockRejectedValueOnce(new Error('disk full'))
    await expect(restoreBackupObject(data)).rejects.toThrow('disk full')
    batch.mockRestore()
    expect(tx.merchant).toBe('before')
    expect((await rows()).map(t => t.merchant)).toEqual(['before'])
    // and the same rows can still be restored afterwards
    await restoreBackupObject(data)
    expect((await rows()).map(t => t.merchant)).toEqual(['from backup'])
  })

  test('duplicate ids are rejected before anything changes', async () => {
    await spend('keep')
    const data = await buildBackupObject()
    data.tables.transactions.push({ ...data.tables.transactions[0] })
    await expect(restoreBackupObject(data)).rejects.toThrow(/damaged/)
    expect(await rows()).toHaveLength(1)
  })

  test('after the app is killed mid restore, the next start removes only unused photos', async () => {
    const fs = memoryFs()
    await withReceipt('current', 'receipt_9.jpg')
    fs.files.set(`${DIR}/receipt_9.jpg`, photo(9))
    fs.files.set(`${DIR}/receipt_restored_ab_0.jpg`, photo(1))
    fs.files.set(`${DIR}/receipt_unrelated.jpg`, photo(2))
    fs.files.set(`${STAGING}/1.part`, photo(3))
    await fs.writeText(`${STAGING}/journal.json`, JSON.stringify(['receipt_9.jpg', 'receipt_restored_ab_0.jpg']))
    await cleanupRestore({ fs, receiptsDir: DIR, stagingDir: STAGING, currentReceiptPaths })
    expect(filesIn(fs, DIR)).toEqual([`${DIR}/receipt_9.jpg`, `${DIR}/receipt_unrelated.jpg`])
    expect(filesIn(fs, STAGING)).toEqual([])
  })
})

describe('version 1 backups', () => {
  test('still restore, keeping a photo this phone has and clearing one it does not', async () => {
    const fs = memoryFs()
    await withReceipt('here', 'receipt_1.jpg')
    await withReceipt('elsewhere', 'receipt_2.jpg')
    const old = await encryptText(JSON.stringify(await buildBackupObject()), PASS, { randomBytes, iterations: 2 })
    await fs.writeText(FILE, old)
    await wipeAllData()
    fs.files.set(`${DIR}/receipt_1.jpg`, photo(1))
    const { counts } = await restore(fs)
    expect(counts).toMatchObject({ transactions: 2, photos: 0, skippedPhotos: 0, missingPhotos: 1 })
    expect(await state()).toEqual([['elsewhere', null], ['here', uri('receipt_1.jpg')]])
  })

  test('garbage and a wrong passphrase are refused', async () => {
    const fs = memoryFs()
    await fs.writeText(FILE, 'not a backup at all')
    await expect(restore(fs)).rejects.toThrow(/not an Outspend backup/)
    await fs.writeText(FILE, await encryptText('{}', 'other', { randomBytes, iterations: 2 }))
    await expect(restore(fs)).rejects.toThrow(/Wrong passphrase/)
  })

  test.each([2000001, 1e12, 0, -1, 1.5, '100000', null])('a file asking for %p iterations is refused before any key work', async (iter) => {
    const fs = memoryFs()
    const file = JSON.parse(await encryptText('{}', PASS, { randomBytes, iterations: 2 }))
    await fs.writeText(FILE, JSON.stringify({ ...file, iter }))
    await expect(restore(fs)).rejects.toThrow(/damaged\./)
  })
})

describe('small parts', () => {
  test('only known settings are taken from a backup', () => {
    expect(backupSettings({ settings: { region: 'US', lockEnabled: true, lastEntitledAt: 9 } })).toEqual({ region: 'US' })
    expect(backupSettings({})).toEqual({})
  })

  test('each backup uses a new salt and file id', async () => {
    const fs = memoryFs()
    const data = { format: 'outspend-backup', version: 1, tables: {} }
    const header = async () => { await write(fs, data); const { head } = split(fs.files.get(FILE)); return JSON.parse(new TextDecoder().decode(head.slice(MAGIC.length + 4))) }
    const [a, b] = [await header(), await header()]
    expect(a.salt).not.toBe(b.salt)
    expect(a.fileId).not.toBe(b.fileId)
  })

  test('a backup that cannot be written leaves no file', async () => {
    const fs = memoryFs()
    fs.appendBytes = async () => { throw new Error('disk full') }
    await expect(write(fs, { format: 'outspend-backup', version: 1, tables: {} })).rejects.toThrow('disk full')
    expect(fs.files.has(FILE)).toBe(false)
  })

  test('the photo summary mentions skipped and missing photos', () => {
    expect(photoSummary({ photos: 1 })).toBe('1 receipt photo included.')
    expect(photoSummary({ photos: 2, skippedPhotos: 1, missingPhotos: 3 }, 'restored'))
      .toBe('2 receipt photos restored. 1 receipt photo left out as too large. 3 receipt photos could not be found.')
  })
})
