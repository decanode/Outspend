import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

// The last known answer, so a sheet that mounts already open does not animate before we ask again.
let lastKnown = false

/** True while the phone asks apps to reduce motion. */
export default function useReduceMotion() {
  const [reduce, setReduce] = useState(lastKnown)
  useEffect(() => {
    let alive = true
    const update = (value) => { lastKnown = value; if (alive) setReduce(value) }
    AccessibilityInfo.isReduceMotionEnabled().then(update).catch(() => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', update)
    return () => { alive = false; sub.remove() }
  }, [])
  return reduce
}
