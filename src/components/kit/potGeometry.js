// Pure geometry for the money pot, in the 250 x 212 viewBox of the mockup.

export const POT_WIDTH = 250
export const POT_HEIGHT = 212
const BOTTOM = 206 // lowest point of the pot body
const FULL = 66 // liquid surface when full: just under the neck's flare
const WAVE = 10
const WAVE_PERIOD = 125 // one crest and one trough

export const POT_BODY = 'M88 46h74c-3 12 2 18 16 24 31 14 48 39 48 68 0 43-45 68-101 68S24 181 24 138c0-29 17-54 48-68 14-6 19-12 16-24z'

export const clampLevel = (level) => (Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0)

/** The liquid shape for a level of 0-1, or null when the pot is empty. */
export const liquidPath = (level) => {
  const l = clampLevel(level)
  if (l === 0) return null
  const y = Math.round(BOTTOM - l * (BOTTOM - FULL))
  // The wave slides sideways as the level moves, so the surface looks alive without a timer.
  const start = -Math.round(((1 - l) * 500) % WAVE_PERIOD) + 0
  return `M${start} ${y}q31-${WAVE} 62 0t63 0t63 0t62 0t63 0t62 0V${POT_HEIGHT}H${start}z`
}

/** Shrinks long amounts so they stay inside the pot's label. */
export const valueFontSize = (text) => {
  const length = String(text || '').length
  return length <= 5 ? 48 : Math.max(22, Math.floor(270 / length))
}

const COIN_MS = 750
const COINS_MS = 1900 // the last coin of one movement has landed by now
const STEPS = 8

export const coinTiming = (count) => ({ duration: COIN_MS, gap: count > 1 ? Math.min(130, Math.floor((COINS_MS - COIN_MS) / (count - 1))) : 0 })

const mix = (a, b, k) => a + (b - a) * k

/**
 * The flight of coin number `index`, sampled in viewBox units for native-driver interpolation:
 * { at, x, y, opacity, turn }. 'in' drops from above into the mouth; 'out' jumps out and falls aside.
 */
export const coinPath = (kind, index) => {
  const side = ((index * 0.618 + 0.17) % 1) * 2 - 1 // spread without randomness
  const mouthX = POT_WIDTH / 2 + side * 18
  const at = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS)
  const x = at.map(k => (kind === 'in'
    ? mix(POT_WIDTH / 2 + side * 150, mouthX, k)
    : mix(mouthX, POT_WIDTH / 2 + (side >= 0 ? 1 : -1) * (95 + Math.abs(side) * 55), k)))
  const y = at.map(k => (kind === 'in'
    ? mix(-30, 40, k * k) - Math.sin(Math.PI * k) * 38
    : mix(40, 200, k * k) - Math.sin(Math.PI * Math.min(1, k * 1.25)) * 70))
  const fade = (k) => (kind === 'in' ? (k < 0.875 ? 1 : 0) : (k <= 0.625 ? 1 : (1 - k) / 0.375))
  // unseen before it starts: a delayed coin must not wait on screen
  const opacity = at.map(k => (k === 0 ? 0 : fade(k)))
  const turn = at.map(k => `${Math.round(index * 47 + k * 630)}deg`)
  return { at, x, y, opacity, turn }
}
