import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'
import useReduceMotion from './useReduceMotion'
import { planPot, levelBefore } from '../services/PotMotion'
import { peekSettings, updateSettings } from '../services/Settings'
import { buzz } from '../services/Haptics'

/** Wait for payments arriving together (and a closing sheet) before deciding what to play. */
export const SETTLE_MS = 600
export const PHASE_MS = 2100
const LAND_MS = { in: 800, out: 300 } // when the level starts to follow the coins

const inFront = (state) => state !== 'background' && state !== 'inactive'

const useAppInFront = () => {
  const [front, setFront] = useState(() => inFront(AppState.currentState))
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setFront(inFront(state)))
    return () => sub.remove()
  }, [])
  return front
}

/**
 * Plays the changes since the pot was last seen (services/PotMotion). It drives only the drawn
 * level and the coins: the amounts on screen are always the live ones.
 * `visible`: the Today tab is focused and nothing of its own covers it.
 * Returns { level, playing: phase or null, skip }.
 */
export default function usePotMotion({ visible, txs, result, salarySource }) {
  const reduceMotion = useReduceMotion()
  const active = useAppInFront() && visible
  const [level, setLevel] = useState(() => levelBefore(peekSettings().potSeen, result))
  const [playing, setPlaying] = useState(null)
  const timers = useRef([])
  const target = useRef(level)
  const busy = !!playing

  const clear = useCallback(() => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }, [])

  /** Ends whatever is playing on the true level. */
  const skip = useCallback(() => {
    clear()
    setPlaying(null)
    setLevel(target.current)
  }, [clear])

  const play = useCallback((phases) => {
    const later = (ms, fn) => timers.current.push(setTimeout(fn, ms))
    phases.forEach((phase, i) => {
      const at = i * PHASE_MS
      const begin = () => { setPlaying({ ...phase, key: `${Date.now()}:${i}` }); setLevel(phase.from) }
      if (i) later(at, begin)
      else begin()
      later(at + LAND_MS[phase.kind], () => setLevel(phase.to))
    })
    later(phases.length * PHASE_MS, skip)
    buzz()
  }, [skip])

  // Leaving the tab, covering it or going to the background ends the animation; it never replays.
  useEffect(() => {
    if (active && !reduceMotion) return
    clear()
    // Not a timer: timers can be held while the app is in the background.
    Promise.resolve().then(skip)
  }, [active, reduceMotion, clear, skip])
  useEffect(() => clear, [clear])

  // While something plays, newer payments wait; they are compared with the saved look afterwards.
  useEffect(() => {
    if (!active || busy) return undefined
    let alive = true
    const timer = setTimeout(async () => {
      // Asked directly: on the first screen the hook may not have its answer yet.
      const still = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false)
      if (!alive) return
      const seen = peekSettings().potSeen
      const plan = planPot({ txs, result, seen, salarySource, now: Date.now() })
      // Saved before anything plays, so a skipped or interrupted animation is never shown twice.
      if (plan.snapshot || seen) updateSettings({ potSeen: plan.snapshot })
      target.current = plan.snapshot ? plan.to : null
      if (!still && plan.phases.length) play(plan.phases)
      else setLevel(target.current)
    }, SETTLE_MS)
    return () => { alive = false; clearTimeout(timer) }
  }, [active, busy, txs, result, salarySource, play])

  const live = result && result.available ? result.pot.fill : 0
  return { level: reduceMotion || level === null ? live : level, playing: active && !reduceMotion ? playing : null, skip }
}
