// Pure geometry for the money pot, in the 250 x 212 viewBox of the mockup.

export const POT_WIDTH = 250
export const POT_HEIGHT = 212
const BOTTOM = 206 // lowest point of the pot body
const FULL = 66 // liquid surface when full: just under the neck's flare
const WAVE = 10

export const POT_BODY = 'M88 46h74c-3 12 2 18 16 24 31 14 48 39 48 68 0 43-45 68-101 68S24 181 24 138c0-29 17-54 48-68 14-6 19-12 16-24z'

export const clampLevel = (level) => (Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0)

/** The liquid shape for a level of 0-1, or null when the pot is empty. */
export const liquidPath = (level) => {
  const l = clampLevel(level)
  if (l === 0) return null
  const y = Math.round(BOTTOM - l * (BOTTOM - FULL))
  return `M0 ${y}q31-${WAVE} 62 0t63 0t63 0t62 0V${POT_HEIGHT}H0z`
}

/** Shrinks long amounts so they stay inside the pot. */
export const valueFontSize = (text) => {
  const length = String(text || '').length
  return length <= 5 ? 56 : Math.max(24, Math.floor(308 / length))
}
