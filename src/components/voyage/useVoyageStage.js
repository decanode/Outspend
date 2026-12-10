import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadVoyageState, commitVoyageState, applyRescue } from '../../data/voyage'
import { peekSettings } from '../../services/Settings'
import { celebrate, soft } from '../../services/Haptics'
import { ceremonyPlan, salvageText } from '../../voyage/ceremony'
import { rescueOptions, shouldOfferRescue } from '../../voyage/rescue'
import { sceneConfigFrom } from '../../voyage/sceneConfig'
import { previousConfig, runSequence } from '../../voyage/stage'
import useReduceMotion from '../useReduceMotion'

const DEBOUNCE_MS = 150
const BANNER_MS = 5000

const sameDeps = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
const differs = (state, settings) => (
  settings.voyagePreviousTier !== state.tier || JSON.stringify(settings.voyageSummary) !== JSON.stringify(state.summary)
)

/**
 * Loads the voyage when `deps` change, plays ceremonies for what happened (loan paid off, new boat, fresh period)
 * and hands the Today screen what it needs. `sceneRef` is the ref given to <VoyageScene>.
 */
export default function useVoyageStage({ sceneRef, deps = [] }) {
  const reduceMotion = useReduceMotion()
  const [loaded, setLoaded] = useState({ state: null, pot: null })
  const [banner, setBanner] = useState(null)
  const [ceremony, setCeremony] = useState(null)
  const [rescueOpen, setRescueOpen] = useState(false)

  const alive = useRef(true)
  const loadId = useRef(0)
  const running = useRef(false)
  const rerun = useRef(false)
  const queue = useRef(null)
  const waiting = useRef(null) // { name, finish } while a ceremony runs
  const debounce = useRef(null)
  const bannerTimer = useRef(null)
  const lastDeps = useRef(null)
  const loadRef = useRef(null)

  const clearBannerTimer = () => { if (bannerTimer.current) { clearTimeout(bannerTimer.current); bannerTimer.current = null } }

  const play = useCallback(async (state) => {
    const settings = peekSettings()
    if (!settings.voyageSetupDone) return
    const events = Array.isArray(state.events) ? state.events : []
    if (!events.length) {
      if (differs(state, settings)) await commitVoyageState(state)
      return
    }
    const plan = ceremonyPlan(events, state, settings.voyageSummary)
    clearBannerTimer()
    const start = (item, finish) => {
      setBanner(item.banner)
      if (item.haptic === 'celebrate') celebrate(); else soft()
      const scene = sceneRef && sceneRef.current
      if (!item.name || !scene) { finish(); return }
      waiting.current = { name: item.name, finish }
      setCeremony(item) // the effect below starts it once the scene has the matching config
    }
    queue.current = runSequence(plan, start, { onItemDone: () => { waiting.current = null; if (alive.current) setCeremony(null) } })
    await queue.current.promise
    queue.current = null
    if (!alive.current) return
    setCeremony(null)
    bannerTimer.current = setTimeout(() => { bannerTimer.current = null; setBanner(null) }, BANNER_MS)
    await commitVoyageState(state)
  }, [sceneRef])

  const load = useCallback(async () => {
    const id = ++loadId.current
    let result
    try { result = await loadVoyageState() } catch (e) { console.error('Could not work out the voyage', e); return }
    if (!alive.current || id !== loadId.current) return
    setLoaded({ state: result.state, pot: result.pot })
    if (running.current) { rerun.current = true; return }
    running.current = true
    try { await play(result.state) } catch (e) { console.error('The voyage ceremony failed', e) }
    running.current = false
    // A newer state arrived during the plan: load again, so it sees what was just committed.
    if (rerun.current && alive.current) { rerun.current = false; if (loadRef.current) loadRef.current() }
  }, [play])
  useEffect(() => { loadRef.current = load })

  useEffect(() => {
    if (sameDeps(lastDeps.current, deps)) return
    lastDeps.current = deps
    if (debounce.current) clearTimeout(debounce.current)
    debounce.current = setTimeout(() => { debounce.current = null; load() }, DEBOUNCE_MS)
  })

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (debounce.current) clearTimeout(debounce.current)
      clearBannerTimer()
      if (queue.current) queue.current.cancel()
    }
  }, [])

  // Runs after the scene has been given the config for this ceremony (child effects run first).
  useEffect(() => {
    if (!ceremony || !ceremony.name) return
    const scene = sceneRef && sceneRef.current
    if (scene) scene.ceremony(ceremony.name, { leak: ceremony.leak })
    else if (waiting.current) waiting.current.finish()
  }, [ceremony, sceneRef])

  const onSceneDone =useCallback((name) => {
    const w = waiting.current
    if (w && w.name === name) w.finish()
  }, [])
  const dismissBanner = useCallback(() => { clearBannerTimer(); setBanner(null) }, [])

  const { state, pot } = loaded
  const config = useMemo(() => {
    const base = sceneConfigFrom(state, { reduceMotion })
    return ceremony ? previousConfig(base, ceremony) : base
  }, [state, reduceMotion, ceremony])

  const rescue = {
    offer: !!state && shouldOfferRescue(state, peekSettings()),
    options: pot ? rescueOptions(pot) : null,
    open: rescueOpen,
    setOpen: setRescueOpen,
    pick: async (option) => {
      setRescueOpen(false)
      try { await applyRescue(option, state && state.summary ? state.summary.periodKey : null) } catch (e) { console.error('Could not apply that choice', e) }
      load()
    },
  }

  return { state, pot, config, banner, dismissBanner, onSceneDone, rescue, salvage: salvageText(state), reload: load }
}
