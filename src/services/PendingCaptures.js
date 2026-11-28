import { File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { handleSharedText } from './SmsIngest'
import { parsePendingLines } from './SharedCapture'
import { getSettings, updateSettings } from './Settings'
import { captureEntry, addEntry } from './CaptureStatus'
import { loadCategories } from '../data/categories'
import { applyRegionSettings, guessRegionId } from '../regions'

// The iPhone "Add transaction to Outspend" Shortcuts action (plugins/ios/OutspendCaptureIntent.swift) runs
// without opening the app and queues each bank message in this file, one JSON object per line.
//
// Nothing here writes to a file. The queue is renamed to a batch of its own, and a batch is deleted
// only after every message in it was saved. So a failed save, even on a full disk, loses nothing: the
// batch stays and is tried again. A message saved earlier is recognised by its id.
const QUEUE = 'pending-captures.jsonl'
const BATCH_PREFIX = 'pending-captures.processing' // also matches the single batch name used before
const ANY_CAPTURE_FILE = /^pending-captures.*\.jsonl$/
const APP_GROUP = 'group.com.decanode.outspend'
const MAX_READS = 3 // the action may append to a batch it opened just before the rename

const captureDirs = () => [Paths.appleSharedContainers?.[APP_GROUP], Paths.document].filter(Boolean)

const filesIn = (dir, matches) => dir.list().filter(item => matches(item.name))

const batchesIn = (dir) =>
  filesIn(dir, name => name.startsWith(BATCH_PREFIX)).map(f => f.name).sort()

const newBatch = (dir) => {
  for (let stamp = Date.now(); ; stamp++) {
    const file = new File(dir, `${BATCH_PREFIX}-${stamp}.jsonl`)
    if (!file.exists) return file
  }
}

// Keeping the status must never stop a message from being saved.
const note = async (entry) => {
  try {
    const settings = await getSettings()
    await updateSettings({ captureLog: addEntry(settings.captureLog, entry) })
  } catch (e) {
    console.error('Could not keep the capture status', e)
  }
}

/** Save one batch. The file is deleted only when nothing in it is left unsaved. */
const saveBatch = async (dir, name) => {
  const file = new File(dir, name)
  let raw = await file.text()
  let added = 0
  for (let read = 0; read < MAX_READS; read++) {
    let unsaved = 0
    for (const { text, at } of parsePendingLines(raw)) {
      try {
        const r = await handleSharedText(text, at, { queued: true })
        if (!r) unsaved++ // the app is not set up: keep the message
        else {
          if (r.created || r.merged) added++
          await note(captureEntry(text, r))
        }
      } catch (e) {
        unsaved++
        console.error('Could not save a queued message', e)
        await note(captureEntry(text, null, { error: true }))
      }
    }
    if (unsaved) return added
    const again = await file.text()
    if (again === raw) {
      file.delete()
      return added
    }
    raw = again
  }
  return added // still growing: kept for next time
}

// The queue may be written in a background launch, before App.js has applied the user's settings.
const prepare = async (settings) => {
  applyRegionSettings({
    region: settings.region || guessRegionId(Intl.DateTimeFormat().resolvedOptions().locale),
    currency: settings.currency, numberStyle: settings.numberStyle,
  })
  await loadCategories().catch(e => console.error('Could not load categories', e))
}

const drainDir = async (dir) => {
  const queue = new File(dir, QUEUE)
  if (!queue.exists && !batchesIn(dir).length) return 0
  const settings = await getSettings()
  if (!settings.isOnboarded) return 0
  await prepare(settings)
  if (queue.exists) await queue.move(newBatch(dir)) // never onto a batch that is still waiting
  let added = 0
  for (const name of batchesIn(dir)) {
    try {
      added += await saveBatch(dir, name)
    } catch (e) {
      console.error('Could not read queued messages', e) // the batch is kept and retried next time
    }
  }
  return added
}

// One job at a time: launch, resume and the background task can all ask together.
let chain = Promise.resolve()
const serialise = (job) => {
  const run = chain.then(job, job)
  chain = run.catch(() => {})
  return run
}

/** Add everything queued by the background action. Returns how many messages were added. */
export const drainPendingCaptures = () => serialise(async () => {
  if (Platform.OS !== 'ios') return 0
  let total = 0
  for (const dir of captureDirs()) {
    try {
      total += await drainDir(dir)
    } catch (e) {
      console.error('Could not read queued messages', e)
    }
  }
  return total
})

/** For "Delete all data": remove every queued message. Resolves to the names that could not be removed. */
export const clearPendingCaptures = () => serialise(async () => {
  if (Platform.OS !== 'ios') return []
  const failed = []
  for (const dir of captureDirs()) {
    try {
      for (const file of filesIn(dir, name => ANY_CAPTURE_FILE.test(name))) {
        try { file.delete() } catch { failed.push(file.name) }
      }
    } catch (e) {
      console.error('Could not list queued messages', e)
      failed.push(QUEUE)
    }
  }
  return failed
})
