import { wipeAppFiles } from '../src/services/DataWipe'

const DOCS = '/data/user/0/app/files'
const CACHE = '/data/user/0/app/cache'

// A flat file list; a folder exists while something is inside it.
const memoryFs = (paths, locked = []) => {
  const files = new Set(paths)
  const under = (dir) => [...files].filter(f => f === dir || f.startsWith(`${dir}/`))
  return {
    files,
    exists: async (p) => under(p).length > 0,
    readDir: async (dir) => [...new Set(under(dir).map(f => f.slice(dir.length + 1).split('/')[0]))]
      .map(name => ({ name, isFile: () => files.has(`${dir}/${name}`) })),
    unlink: async (p) => {
      if (locked.includes(p)) throw new Error('busy')
      under(p).forEach(f => files.delete(f))
    },
  }
}

const OURS = [
  `${DOCS}/receipts/receipt_1.jpg`,
  `${DOCS}/receipts_restore/journal.json`,
  `${CACHE}/DocumentPicker/abc.outspend`,
  `${CACHE}/Print/report.pdf`,
  `${CACHE}/Outspend_backup_2026-11-26.outspend`,
  `${CACHE}/Outspend_Export.csv`,
  `${CACHE}/Outspend_Export.json`,
  `${CACHE}/VisionCamera_123.jpg`,
]
const KEPT = [
  `${DOCS}/watermelon.db`,
  `${DOCS}/other/receipt_1.jpg`,
  `${CACHE}/http-cache/x`,
  `${CACHE}/unrelated.csv`,
  '/storage/emulated/0/Download/Outspend_Export.csv',
]

const wipe = (fs, dirs = {}) => wipeAppFiles({ fs, documentDir: DOCS, cacheDir: CACHE, ...dirs })

test('removes photos, staging and temporary files, and nothing else', async () => {
  const fs = memoryFs([...OURS, ...KEPT])
  expect(await wipe(fs)).toEqual([])
  expect([...fs.files].sort()).toEqual([...KEPT].sort())
})

test('an app with no files is fine', async () => {
  expect(await wipe(memoryFs([]))).toEqual([])
})

test('one failure is reported and the rest is still removed', async () => {
  const fs = memoryFs(OURS, [`${DOCS}/receipts`])
  expect(await wipe(fs)).toEqual([`${DOCS}/receipts`])
  expect([...fs.files]).toEqual([`${DOCS}/receipts/receipt_1.jpg`])
})

test.each(['', '/', undefined, '/data', '/data/app/../..'])('refuses the folder %p without touching anything', async (bad) => {
  const fs = memoryFs(OURS)
  await expect(wipe(fs, { documentDir: bad })).rejects.toThrow()
  await expect(wipe(fs, { cacheDir: bad })).rejects.toThrow()
  expect(fs.files.size).toBe(OURS.length)
})
