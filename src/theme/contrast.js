// WCAG 2.x contrast maths (pure).

const channels = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))

const luminance = (hex) => {
  const [r, g, b] = channels(hex).map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The color seen when `top` is drawn over `bottom` at `alpha` (0-1). Both are #RRGGBB. */
export const blend = (top, bottom, alpha) => {
  const under = channels(bottom)
  return '#' + channels(top).map((v, i) => Math.round(v * alpha + under[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')
}
