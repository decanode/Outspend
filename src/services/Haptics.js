import * as Haptics from 'expo-haptics'
import { peekSettings } from './Settings'

/** One light tap after something succeeded. Does nothing when turned off, and never throws. */
export const buzz = () => {
  try {
    if (peekSettings().haptics === false) return
    const done = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (done && done.catch) done.catch(() => {})
  } catch { /* no vibrator, or the native module is missing */ }
}
