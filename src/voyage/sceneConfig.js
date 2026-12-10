// Pure: turns a VoyageState into the config the Voyage scene understands (docs/redesign/VOYAGE_SCENE.md).
// No React Native imports, no money amounts.

export const DEFAULT_CONFIG = Object.freeze({
  tier: 0, weather: 'calm', night: false, leaks: [], coins: 1, reduceMotion: false,
})

const WEATHER = { calm: 'calm', breezy: 'breezy', choppy: 'choppy', storm_warning: 'storm', whirlpool: 'whirl' }
const SEA_WORDS = { calm: 'calm', breezy: 'breezy', choppy: 'choppy', storm_warning: 'stormy', whirlpool: 'a whirlpool' }
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three']

const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const isNight = (now) => {
  const h = new Date(now).getHours()
  return h >= 19 || h < 5
}

export const sceneConfigFrom = (state, { now = Date.now(), reduceMotion = false } = {}) => {
  if (!state || typeof state !== 'object') return { ...DEFAULT_CONFIG, leaks: [], night: isNight(now), reduceMotion: !!reduceMotion }
  const holes = Array.isArray(state.holes) ? state.holes : []
  return {
    tier: Math.round(clamp(num(state.tier, 0), 0, 10)),
    weather: WEATHER[state.seaState] || 'calm',
    night: isNight(now),
    leaks: holes.slice(0, 3).filter(h => h && typeof h === 'object').map(h => ({
      stage: Math.round(clamp(num(h.stage, 0), 0, 5)),
      size: clamp((num(h.radius, 3) - 3) / 17, 0, 1),
      pressure: clamp(0.4 + 0.6 * num(h.jetPressure, 0.5), 0.2, 1),
    })),
    coins: clamp(num(state.coins, 1), 0, 1),
    reduceMotion: !!reduceMotion,
  }
}

/** One or two calm sentences for screen readers. Never any amounts. */
export const sceneSummary = (state) => {
  if (!state || typeof state !== 'object') return 'A boat on a calm sea.'
  const name = typeof state.tierName === 'string' && state.tierName ? state.tierName : 'boat'
  const sea = SEA_WORDS[state.seaState] || 'calm'
  const holes = (Array.isArray(state.holes) ? state.holes : []).slice(0, 3)
  const where = state.seaState === 'whirlpool' ? 'near a whirlpool' : `on a ${sea} sea`
  const parts = [`Your ${name.toLowerCase()} is ${where}.`]
  if (holes.length) {
    const patched = holes.filter(h => h && num(h.stage, 0) > 0).length
    const n = NUMBER_WORDS[holes.length]
    parts.push(`${n} ${holes.length === 1 ? 'loan is' : 'loans are'} being patched${patched ? `, ${patched === holes.length ? 'each with boards on' : `${NUMBER_WORDS[patched].toLowerCase()} with boards on`}` : ''}.`)
  } else {
    parts.push('No loans are leaking.')
  }
  const pct = Math.round(clamp(num(state.coins, 0), 0, 1) * 100)
  parts.push(`The treasure chest is ${pct} percent full.`)
  return parts.join(' ')
}
