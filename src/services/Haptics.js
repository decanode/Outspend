import * as Haptics from 'expo-haptics'
import { peekSettings } from './Settings'

const quiet = () => {
  try { return peekSettings().haptics === false } catch { return true }
}

/** A success vibration for a celebration (a loan paid off, a new boat). Respects the setting, never throws. */
export const celebrate = () => {
  try {
    if (quiet()) return
    const done = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    if (done && done.catch) done.catch(() => {})
  } catch { /* no vibrator, or the native module is missing */ }
}

/** A light tap for a gentle moment (a refit, a fresh start). Respects the setting, never throws. */
export const soft = () => {
  try {
    if (quiet()) return
    const done = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (done && done.catch) done.catch(() => {})
  } catch { /* no vibrator, or the native module is missing */ }
}

/** One light tap after something succeeded. Does nothing when turned off, and never throws. */
export const buzz = () => {
  try {
    if (peekSettings().haptics === false) return
    const done = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (done && done.catch) done.catch(() => {})
  } catch { /* no vibrator, or the native module is missing */ }
}
