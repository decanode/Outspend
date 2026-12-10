// Queued payment notifications -> saved payments. The native service only queues; everything is read
// and saved here, through the same path as a bank SMS (SmsIngest.handleNotificationMessages).
import { isNotificationCaptureAvailable, drainQueue, ackBatch, getAllowlist, requestRebind, isListenerEnabled } from '../native/NotificationCapture'
import { handleNotificationMessages } from './SmsIngest'
import { messagesFromLines } from './NotificationParser'
import { getSettings } from './Settings'

// One job at a time: the headless task, resume and launch may all ask together.
let chain = Promise.resolve()
const serialise = (job) => {
  const run = chain.then(job, job)
  chain = run.catch(() => {})
  return run
}

/**
 * Save what the listener queued. A batch is confirmed (deleted) only after it was saved, so a failure
 * leaves it for the next try; saving is idempotent. Returns how many payments were added.
 */
export const drainNotificationQueue = () => serialise(async () => {
  if (!isNotificationCaptureAvailable) return 0
  const settings = await getSettings()
  if (!settings.isOnboarded) return 0 // keep the queue until the app is set up
  const batches = await drainQueue()
  if (!batches.length) return 0
  const allowed = await getAllowlist() // null when unknown: the built-in list is used
  let added = 0
  for (const { batch, items } of batches) {
    try {
      const messages = messagesFromLines(items, { allowed })
      if (messages.length) {
        const r = await handleNotificationMessages(messages)
        if (!r) continue // the app is not set up yet: keep the batch
        added += r.created + r.merged
      }
      await ackBatch(batch)
    } catch (e) {
      console.error('Could not save queued notifications', e) // the batch stays and is tried again
    }
  }
  return added
})

/** On resume: save what was queued, and reconnect the listener if the system dropped it. */
export const refreshNotificationCapture = async () => {
  if (!isNotificationCaptureAvailable) return
  if (await isListenerEnabled()) await requestRebind()
  await drainNotificationQueue()
}
