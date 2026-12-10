import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { isNotificationCaptureAvailable, isListenerEnabled } from '../../native/NotificationCapture'

/** Whether the phone lets Outspend read payment notifications. Checked again whenever the app comes back. */
export default function useNotificationAccess() {
  const [enabled, setEnabled] = useState(false)
  const refresh = useCallback(async () => setEnabled(await isListenerEnabled()), [])
  useEffect(() => {
    if (!isNotificationCaptureAvailable) return undefined
    let alive = true
    isListenerEnabled().then(on => { if (alive) setEnabled(on) })
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refresh() })
    return () => { alive = false; sub.remove() }
  }, [refresh])
  return { available: isNotificationCaptureAvailable, enabled, refresh }
}
