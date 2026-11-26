import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

/** "Now", refreshed when the app or this tab comes back, so date-based figures do not go stale. */
export default function useNow(navigation) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh() })
    const unsubscribe = navigation ? navigation.addListener('focus', refresh) : null
    return () => { sub.remove(); if (unsubscribe) unsubscribe() }
  }, [navigation])
  return now
}
