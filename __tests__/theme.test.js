import { palettes, resolveScheme } from '../src/theme/tokens'
import { contrastRatio, blend } from '../src/theme/contrast'
import { clampLevel, liquidPath, valueFontSize } from '../src/components/kit/potGeometry'

// Every text/background pair used by ui.js, the kit and the tab bar: [text, background].
const TEXT_PAIRS = [
  ['ink', 'bg'], ['ink', 'surface'], ['ink', 'soft'],
  ['mute', 'bg'], ['mute', 'surface'], ['mute', 'soft'],
  ['primary', 'surface'], ['primary', 'soft'],
  ['alert', 'bg'], ['alert', 'surface'], ['alert', 'soft'],
  ['good', 'bg'], ['good', 'surface'], ['good', 'soft'],
  ['onPrimary', 'primary'], ['onHero', 'hero'], ['onGold', 'gold'],
]

describe.each(['light', 'dark'])('%s theme', (scheme) => {
  const c = palettes[scheme]

  test.each(TEXT_PAIRS)('%s on %s is at least 4.5:1', (text, background) => {
    expect(contrastRatio(c[text], c[background])).toBeGreaterThanOrEqual(4.5)
  })

  test('hero text stays readable over the pot body tint', () => {
    expect(contrastRatio(c.onHero, blend(c.onHero, c.hero, 0.12))).toBeGreaterThanOrEqual(4.5)
  })

  test('has nine distinct chart colors visible on the screen background (3:1)', () => {
    expect(new Set(c.chart).size).toBe(9)
    c.chart.forEach(color => expect(contrastRatio(color, c.bg)).toBeGreaterThanOrEqual(3))
  })
})

test('the always-indigo floating button keeps a white icon readable', () => {
  expect(contrastRatio('#FFFFFF', palettes.light.primary)).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio('#FFFFFF', palettes.light.alert)).toBeGreaterThanOrEqual(4.5)
})

test('contrast maths matches the WCAG extremes', () => {
  expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
  expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
})

test('theme preference wins over the phone, System follows it', () => {
  expect(resolveScheme('light', 'dark')).toBe('light')
  expect(resolveScheme('dark', 'light')).toBe('dark')
  expect(resolveScheme('system', 'dark')).toBe('dark')
  expect(resolveScheme(undefined, null)).toBe('light')
})

test('pot level is clamped and long amounts shrink', () => {
  expect(clampLevel(-1)).toBe(0)
  expect(clampLevel(2)).toBe(1)
  expect(clampLevel(NaN)).toBe(0)
  expect(liquidPath(0)).toBeNull()
  expect(liquidPath(1)).toContain('M0 66')
  expect(liquidPath(0.5)).toContain('M0 136')
  expect(valueFontSize('$640')).toBe(48)
  expect(valueFontSize('$1,23,45,678')).toBeLessThan(40)
})
