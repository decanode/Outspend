// When to talk about payment notifications. Pure: pass what is known, get what to show.
const DAY = 24 * 60 * 60 * 1000
export const NUDGE_PAUSE_DAYS = 7

/**
 * available: this phone can read notifications (Android with the module).
 * enabled: the user has turned the access on in system settings.
 * accepted: the user has read the explanation and chosen to turn it on.
 * dismissedAt: when "Later" was last tapped, or null.
 * Returns null, { kind: 'offer' } (never turned on) or { kind: 'lost' } (it was on and has stopped).
 */
export const notificationNudge = ({ available, enabled, accepted, dismissedAt, now = Date.now() }) => {
  if (!available || enabled) return null
  if (dismissedAt && now - dismissedAt < NUDGE_PAUSE_DAYS * DAY) return null
  return { kind: accepted ? 'lost' : 'offer' }
}

/** The line shown under "Payment notifications" in Settings. */
export const notificationStatusLine = ({ available, enabled }) => {
  if (!available) return 'Not available on this phone'
  return enabled ? 'On. Reads payment notifications from your payment apps.' : 'Off. Small payments may be missed.'
}
