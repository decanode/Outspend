import { Platform } from 'react-native'
import RNFS from 'react-native-fs'
import { shareAsync } from 'expo-sharing'
import * as DocumentPicker from 'expo-document-picker'
import { getRandomBytes } from 'expo-crypto'
import { BackupError, toBase64, fromBase64, setCryptoBackend } from './BackupCrypto'
import { nativeCryptoBackend } from '../native/BackupCrypto'
import { writeArchive, restoreArchive, cleanupRestore } from './BackupArchive'
import { buildBackupObject, restoreBackupObject, validateBackup, backupSettings, currentReceiptPaths, backupCounts } from './Backup'
import { updateSettings } from './Settings'
import { wipeAppFiles } from './DataWipe'
import { refreshPassReminders, refreshPlanReminders } from './NotificationService'

setCryptoBackend(nativeCryptoBackend)

export { photoSummary } from './BackupArchive'
export const MIN_PASSPHRASE = 8

// CameraVault saves receipts here.
const receiptsDir = () => `${RNFS.DocumentDirectoryPath}/receipts`
const stagingDir = () => `${RNFS.DocumentDirectoryPath}/receipts_restore`
const pickerDir = () => `${RNFS.CachesDirectoryPath}/DocumentPicker`
const toUri = (path) => (Platform.OS === 'android' ? `file://${path}` : path)

const remove = async (path) => { if (await RNFS.exists(path)) await RNFS.unlink(path) }

// The file access BackupArchive expects, over react-native-fs (which speaks base64).
const fs = {
  size: async (path) => ((await RNFS.exists(path)) ? Number((await RNFS.stat(path)).size) : null),
  readRange: async (path, offset, length) => fromBase64(await RNFS.read(path, length, offset, 'base64')),
  readBytes: async (path) => fromBase64(await RNFS.readFile(path, 'base64')),
  readText: (path) => RNFS.readFile(path, 'utf8'),
  writeBytes: async (path, bytes) => { await remove(path); await RNFS.writeFile(path, toBase64(bytes), 'base64') },
  appendBytes: (path, bytes) => RNFS.appendFile(path, toBase64(bytes), 'base64'),
  writeText: async (path, text) => { await remove(path); await RNFS.writeFile(path, text, 'utf8') },
  mkdir: (path) => RNFS.mkdir(path),
  move: (from, to) => RNFS.moveFile(from, to),
  remove,
}

const removeMatching = async (dir, pattern) => {
  if (!(await RNFS.exists(dir))) return
  for (const item of await RNFS.readDir(dir)) if (item.isFile() && pattern.test(item.name)) await remove(item.path)
}

// A shared file may still be being read after the share sheet closes, so exported backups
// are removed later: before the next backup and at the next app start.
const removeOldExports = () => removeMatching(RNFS.CachesDirectoryPath, /^Outspend_backup_.*\.outspend$/)

/** Run once at app start: finishes or undoes an interrupted restore and clears temporary backup files. */
export const cleanupBackupLeftovers = async () => {
  await cleanupRestore({ fs, receiptsDir: receiptsDir(), stagingDir: stagingDir(), currentReceiptPaths })
  await removeOldExports()
  await removeMatching(pickerDir(), /\.outspend$/i)
}

/** For "Delete all data": receipt photos, restore staging and temporary files. Resolves to what is left. */
export const deleteAppFiles = () =>
  wipeAppFiles({ fs: RNFS, documentDir: RNFS.DocumentDirectoryPath, cacheDir: RNFS.CachesDirectoryPath })

/** Encrypt everything on the device with the passphrase and offer the file to the share sheet. */
export const createEncryptedBackup = async (passphrase) => {
  if ((passphrase || '').length < MIN_PASSPHRASE) throw new BackupError(`Use at least ${MIN_PASSPHRASE} characters.`)
  await removeOldExports()
  const data = await buildBackupObject()
  const day = new Date().toISOString().slice(0, 10)
  const path = `${RNFS.CachesDirectoryPath}/Outspend_backup_${day}.outspend`
  const photos = await writeArchive({ data, passphrase, outPath: path, receiptsDir: receiptsDir(), fs, randomBytes: getRandomBytes })
  await shareAsync(`file://${path}`, { mimeType: 'application/octet-stream', dialogTitle: 'Save your backup somewhere safe' })
  return { ...backupCounts(data), ...photos }
}

/** Let the user choose a backup file. Returns a handle for restoreEncryptedBackup, or null if they cancelled. */
export const pickBackupFile = async () => {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
  if (res.canceled || !res.assets || !res.assets[0]) return null
  return { path: decodeURIComponent(res.assets[0].uri.replace(/^file:\/\//, '')) }
}

/** Decrypt and restore. Replaces all data on the device. */
export const restoreEncryptedBackup = async (file, passphrase) => {
  const { data, counts } = await restoreArchive({
    fs, path: file.path, passphrase, receiptsDir: receiptsDir(), stagingDir: stagingDir(), toUri,
    randomBytes: getRandomBytes, validate: validateBackup, currentReceiptPaths, replaceData: restoreBackupObject,
  })
  await updateSettings({ ...backupSettings(data), isOnboarded: true })
  // The passing-through reminders on this phone now belong to the restored records.
  await refreshPassReminders().catch(e => console.error('Reminders not updated', e))
  await refreshPlanReminders().catch(e => console.error('Reminders not updated', e))
  // Only the picker's own copy, never the user's original.
  if (file.path.startsWith(RNFS.CachesDirectoryPath)) await remove(file.path).catch(() => {})
  return counts
}
