/**
 * The files "Delete all data" removes besides the database. Pure logic: file access goes through
 * `fs` (react-native-fs shape): exists(path), readDir(path) -> [{ name, isFile() }],
 * unlink(path) (removes folders with their contents).
 *
 * Only fixed names directly inside the app's own document and cache folders are touched.
 * Files the user saved or shared elsewhere are never reached.
 */
const DOCUMENT_FOLDERS = ['receipts', 'receipts_restore'] // receipt photos, restore staging
const CACHE_FOLDERS = ['DocumentPicker', 'Print'] // picked backup copies, generated PDFs
const CACHE_FILES = [
  /^Outspend_backup_.*\.outspend$/, // backups made for the share sheet
  /^Outspend_Export\.(csv|json)$/, // data exports
  /^VisionCamera_/, // receipt captures never moved into the receipts folder
]

// An empty or root folder would turn the names above into paths outside the app.
const isAppDir = (dir) => typeof dir === 'string' && /^\/[^/]+\/[^/]+/.test(dir) && !dir.split('/').includes('..')

/** Tries every target, even after a failure. Resolves to the paths that could not be removed. */
export const wipeAppFiles = async ({ fs, documentDir, cacheDir }) => {
  if (!isAppDir(documentDir) || !isAppDir(cacheDir)) throw new Error('App folders are not available')
  const failed = []
  const remove = async (path) => {
    try {
      if (await fs.exists(path)) await fs.unlink(path)
    } catch {
      failed.push(path)
    }
  }
  for (const name of DOCUMENT_FOLDERS) await remove(`${documentDir}/${name}`)
  for (const name of CACHE_FOLDERS) await remove(`${cacheDir}/${name}`)
  try {
    for (const item of await fs.readDir(cacheDir)) {
      if (item.isFile() && CACHE_FILES.some(p => p.test(item.name))) await remove(`${cacheDir}/${item.name}`)
    }
  } catch {
    failed.push(cacheDir)
  }
  return failed
}
