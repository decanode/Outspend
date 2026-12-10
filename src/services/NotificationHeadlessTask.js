// Registered in index.js. Android starts it when a payment notification was queued, also when the app is closed.
import { drainNotificationQueue } from './NotificationIngest'

export default async function NotificationCapturedTask() {
  try {
    await drainNotificationQueue()
  } catch (e) {
    console.error('Notification task failed', e) // never includes the notification text
  }
}
