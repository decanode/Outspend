import { useCallback, useRef } from 'react'
import { Alert } from 'react-native'
import { afterChange } from '../../services/PostChange'
import { initNotifications } from '../../services/NotificationService'
import { failText } from '../../services/PassView'
import { buzz } from '../../services/Haptics'

/** Ask for notification permission. Called only after the user has set a date. */
const askForReminders = async () => {
  try {
    if (!(await initNotifications())) {
      Alert.alert('Date saved', 'You will not get a reminder, because notifications are turned off for Outspend.')
    }
  } catch (e) {
    console.error('Could not set up reminders', e)
  }
}

/**
 * Run one data/pass write: one at a time, plain words when it is refused, then afterChange()
 * (which also reschedules or cancels reminders). Returns the result.
 */
export default function usePassWrite(onDone) {
  const busy = useRef(false)
  return useCallback(async (work, { newDate = false } = {}) => {
    if (busy.current) return { ok: false, reason: 'busy' }
    busy.current = true
    try {
      const result = await work()
      if (!result.ok) {
        Alert.alert('Not saved', failText(result.reason))
        return result
      }
      buzz()
      if (newDate) await askForReminders()
      await afterChange().catch(e => console.error('Update after change failed', e))
      return result
    } catch (e) {
      console.error('Passing-through change failed', e)
      Alert.alert('Not saved', 'Something went wrong. Please try again.')
      return { ok: false, reason: 'error' }
    } finally {
      busy.current = false
      if (onDone) onDone()
    }
  }, [onDone])
}
