import nodeCrypto from 'crypto'
import { writeArchive, restoreArchive } from '../src/services/BackupArchive'
import { setCryptoBackend } from '../src/services/BackupCrypto'

// A stand-in for the Android module, built on Node's own crypto: it must give files the JS code can read, and the reverse.
const node = {
  pbkdf2: async (pw, salt, n) => new Uint8Array(nodeCrypto.pbkdf2Sync(pw, salt, n, 32, 'sha256')),
  seal: async (key, nonce, aad, bytes) => {
    const c = nodeCrypto.createCipheriv('aes-256-gcm', key, nonce); c.setAAD(aad)
    return new Uint8Array(Buffer.concat([c.update(bytes), c.final(), c.getAuthTag()]))
  },
  open: async (key, nonce, aad, bytes) => {
    const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, nonce); d.setAAD(aad)
    d.setAuthTag(bytes.slice(bytes.length - 16))
    return new Uint8Array(Buffer.concat([d.update(bytes.slice(0, bytes.length - 16)), d.final()]))
  },
}

const makeFs = () => {
  const files = new Map()
  return {
    files,
    size: async (p) => (files.has(p) ? files.get(p).length : null),
    readRange: async (p, o, l) => files.get(p).slice(o, o + l),
    readBytes: async (p) => files.get(p),
    readText: async (p) => Buffer.from(files.get(p)).toString('utf8'),
    writeBytes: async (p, b) => { files.set(p, Uint8Array.from(b)) },
    appendBytes: async (p, b) => { const o = files.get(p) || new Uint8Array(0); const n = new Uint8Array(o.length + b.length); n.set(o); n.set(b, o.length); files.set(p, n) },
    writeText: async (p, t) => { files.set(p, new Uint8Array(Buffer.from(t))) },
    mkdir: async () => {}, move: async (a, b) => { files.set(b, files.get(a)); files.delete(a) },
    remove: async (p) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k) },
  }
}
const rnd = (n) => new Uint8Array(nodeCrypto.randomBytes(n))
const data = { app: 'Outspend', tables: { transactions: [{ id: 'a', receipt_path: 'x.jpg' }] }, settings: {} }

const roundTrip = async (writeWith, readWith) => {
  const fs = makeFs()
  fs.files.set('/r/x.jpg', rnd(5000))
  setCryptoBackend(writeWith)
  await writeArchive({ data, passphrase: 'correct horse', outPath: '/o.outspend', receiptsDir: '/r', fs, randomBytes: rnd, iterations: 1000 })
  setCryptoBackend(readWith)
  let seen = null
  await restoreArchive({
    fs, path: '/o.outspend', passphrase: 'correct horse', receiptsDir: '/r2', stagingDir: '/s', toUri: (p) => p, randomBytes: rnd,
    validate: () => {}, currentReceiptPaths: async () => [], replaceData: async (d) => { seen = d; return {} },
  })
  return seen.tables.transactions[0].id
}

afterEach(() => setCryptoBackend(null))

test('a backup made with the native backend opens with the JS code', async () => {
  expect(await roundTrip(node, null)).toBe('a')
})
test('a backup made with the JS code opens with the native backend', async () => {
  expect(await roundTrip(null, node)).toBe('a')
})
test('a native backend that gives wrong answers is switched off and the JS code is used', async () => {
  const bad = { ...node, pbkdf2: async () => new Uint8Array(32) }
  expect(await roundTrip(bad, bad)).toBe('a')
})
