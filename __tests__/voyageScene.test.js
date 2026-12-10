import fs from 'fs'
import path from 'path'
import { sceneConfigFrom, sceneSummary, DEFAULT_CONFIG } from '../src/voyage/sceneConfig'

const at = (hour) => new Date(2026, 5, 10, hour, 30).getTime()
const hole = (over = {}) => ({ stage: 1, radius: 11.5, jetPressure: 0.5, ...over })

describe('sceneConfigFrom', () => {
  it('maps every sea state', () => {
    const map = { calm: 'calm', breezy: 'breezy', choppy: 'choppy', storm_warning: 'storm', whirlpool: 'whirl' }
    for (const [sea, weather] of Object.entries(map)) {
      expect(sceneConfigFrom({ tier: 2, seaState: sea, holes: [], coins: 0.5 }, { now: at(12) }).weather).toBe(weather)
    }
  })
  it('knows night', () => {
    const night = (h) => sceneConfigFrom({ seaState: 'calm' }, { now: at(h) }).night
    expect([night(4), night(5), night(18), night(19), night(23)]).toEqual([true, false, false, true, true])
  })
  it('keeps three leaks and clamps size and pressure', () => {
    const holes = [hole(), hole({ radius: 40, jetPressure: 5 }), hole({ radius: 0, jetPressure: -3 }), hole(), hole()]
    const c = sceneConfigFrom({ tier: 4, seaState: 'calm', holes, coins: 2 }, { now: at(12), reduceMotion: true })
    expect(c.leaks).toHaveLength(3)
    expect(c.leaks[0].size).toBeCloseTo(0.5)
    expect(c.leaks[0].pressure).toBeCloseTo(0.7)
    expect(c.leaks[1]).toMatchObject({ size: 1, pressure: 1 })
    expect(c.leaks[2]).toMatchObject({ size: 0 })
    expect(c.leaks[2].pressure).toBe(0.2)
    expect(c.coins).toBe(1)
    expect(c.tier).toBe(4)
    expect(c.reduceMotion).toBe(true)
  })
  it('is safe with odd input', () => {
    for (const bad of [null, undefined, 5, 'x', {}, { holes: 'no', tier: 'a', coins: NaN, seaState: 'zzz' }]) {
      const c = sceneConfigFrom(bad, { now: at(12) })
      expect(c).toMatchObject({ tier: 0, weather: 'calm', leaks: [], coins: DEFAULT_CONFIG.coins })
      expect(c.reduceMotion).toBe(false)
    }
    expect(sceneConfigFrom(null, { now: at(12) }).coins).toBe(1)
  })
})

describe('sceneSummary', () => {
  const state = { tierName: 'Sail dinghy', seaState: 'choppy', coins: 0.456, holes: [hole({ stage: 2 }), hole({ stage: 1 })] }
  it('is calm and plain', () => {
    const s = sceneSummary(state)
    expect(s).toContain('sail dinghy')
    expect(s).toContain('choppy')
    expect(s).toContain('Two loans are being patched')
    expect(s).toContain('46 percent')
  })
  it('has no digits except the percent, and no money', () => {
    for (const sea of ['calm', 'breezy', 'choppy', 'storm_warning', 'whirlpool']) {
      const s = sceneSummary({ ...state, seaState: sea })
      expect(s.replace(/\d+ percent/, '')).not.toMatch(/\d/)
      expect(s).not.toMatch(/[$€£₹¥]|rs\.?\s|rupee|dollar/i)
      expect(s).not.toMatch(/bankrupt|broke|failed/i)
    }
    expect(sceneSummary({ ...state, seaState: 'whirlpool' })).toContain('whirlpool')
  })
  it('copes with no loans and odd input', () => {
    expect(sceneSummary({ tierName: 'Yacht', seaState: 'calm', coins: 1, holes: [] })).toContain('No loans are leaking')
    expect(typeof sceneSummary(null)).toBe('string')
  })
})

describe('scene page safety', () => {
  const file = path.join(__dirname, '..', 'src', 'voyage', 'sceneHtml.js')
  const exists = fs.existsSync(file)
  const test_ = exists ? it : it.skip
  const html = () => require('../src/voyage/sceneHtml').default

  test_('has no network references outside xmlns', () => {
    // The SVG namespace is an identifier (needed by createElementNS), not an address: it is the one allowed exception.
    const text = html().replace(/xmlns(:\w+)?="[^"]*"/g, '').split('http://www.w3.org/2000/svg').join('')
    expect(text).not.toMatch(/https?:\/\//)
  })
  test_('uses no dynamic code or timers', () => {
    for (const bad of ['eval(', 'new Function', 'fetch(', 'XMLHttpRequest', 'setTimeout(', 'setInterval(']) expect(html()).not.toContain(bad)
  })
  test_('the generated page is exactly the approved source (run scripts/buildVoyageScene.mjs after editing it)', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'voyage', 'scene.source.html'), 'utf8')
    expect(html()).toBe(source)
  })
  test_('has a strict CSP and the Voyage API', () => {
    const h = html()
    expect(h).toMatch(/<meta[^>]+Content-Security-Policy[^>]+default-src 'none'/i)
    expect(h).toMatch(/window\.Voyage\s*=/)
    for (const fn of ['set', 'pause', 'cheer']) expect(h).toMatch(new RegExp(`\\b${fn}\\s*[:(]|\\b${fn}\\s*=`))
  })
})
