// Pure geometry for the money pot, in the 250 x 212 viewBox of the mockup.

export const POT_WIDTH = 250
export const POT_HEIGHT = 212
const BOTTOM = 206 // lowest point of the pot body
const FULL_HEIGHT = 158 // height of the heap when the pot is nearly full

export const POT_BODY = 'M88 46h74c-3 12 2 18 16 24 31 14 48 39 48 68 0 43-45 68-101 68S24 181 24 138c0-29 17-54 48-68 14-6 19-12 16-24z'

export const clampLevel = (level) => (Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0)
const unit = (v) => Math.min(1, Math.max(0, v))

// Half the width of the pot body at some heights, to leave out coins that would never be seen.
const OUTLINE = [[46, 37], [64, 39], [70, 53], [90, 83], [110, 96], [138, 101], [160, 92], [181, 77], [195, 54], [206, 20]]
const halfWidth = (y) => {
  if (y <= OUTLINE[0][0]) return OUTLINE[0][1]
  const i = OUTLINE.findIndex(([at]) => at >= y)
  if (i < 0) return OUTLINE[OUTLINE.length - 1][1]
  const [y0, w0] = OUTLINE[i - 1]
  const [y1, w1] = OUTLINE[i]
  return w0 + ((w1 - w0) * (y - y0)) / (y1 - y0)
}

// A small seeded generator: the heap must look the same every time it is drawn.
const seeded = (start) => {
  let seed = start
  return () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// [tilt in degrees, carries the currency mark]
const LIES = [[-17, false], [-7, true], [0, false], [8, true], [18, false]]
const tenth = (v) => Math.round(v * 10) / 10

const buildPile = () => {
  const random = seeded(7)
  const between = (a, b) => a + random() * (b - a)
  const coins = []
  for (let row = 0, y = 203; y > 46; row += 1, y -= 9) {
    for (let x = 22 + (row % 2 ? 11.5 : 0); x < 232; x += 21.5) {
      const cx = x + between(-3.5, 3.5)
      const cy = y + between(-2.6, 2.6)
      const [tilt, mark] = LIES[Math.floor(random() * LIES.length)]
      const coin = {
        id: coins.length, x: tenth(cx), y: tenth(cy), rx: tenth(between(13.5, 15.5)), ry: tenth(between(6.5, 7.75)),
        tilt, mark, tone: Math.floor(random() * 3), phase: random(),
        // when it joins the heap: by height, the sides a little after the middle
        rank: BOTTOM - cy + 13 * Math.min(1, ((cx - POT_WIDTH / 2) / 92) ** 2) + between(-3, 3),
      }
      if (Math.abs(cx - POT_WIDTH / 2) - coin.rx < halfWidth(cy)) coins.push(coin)
    }
  }
  return coins.sort((a, b) => b.y - a.y) // lower coins are drawn first, so upper ones lie on top
}

/** Every coin the pot can hold. The count is for the look only: it stands for no amount. */
export const PILE = buildPile()
const TOP_RANK = Math.max(...PILE.map(c => c.rank))

/** Coins up to this rank are in the heap at a level of 0-1. */
export const pileThreshold = (level) => {
  const l = clampLevel(level)
  if (l === 0) return -Infinity
  return l * FULL_HEIGHT + 6 + unit((l - 0.9) / 0.1) * Math.max(0, TOP_RANK - FULL_HEIGHT - 6)
}

export const pileAt = (level) => {
  const threshold = pileThreshold(level)
  return PILE.filter(c => c.rank <= threshold)
}

/** 1 for a coin that has only just reached the heap, falling to 0 for one buried deeper. */
export const topness = (coin, level) => unit(1 - (pileThreshold(level) - coin.rank) / 11)

/** How far a top coin is thrown up while the level is moving; `strength` 0 = at rest. */
export const coinLift = (coin, level, strength) => {
  if (!strength) return 0
  const near = topness(coin, level)
  return Math.round(near * unit(strength) * (3 + 9 * Math.abs(Math.sin(level * 55 + coin.phase * 6.3))) * 2) / 2
}

/** Up to three coins on top of a resting heap that may twinkle: { id, x, y } in viewBox units. */
export const twinkleSpots = (level) => {
  const tops = pileAt(level).filter(c => topness(c, level) > 0.4 && c.y > 56 && Math.abs(c.x - POT_WIDTH / 2) < 80)
  const picked = []
  for (const c of tops.sort((a, b) => b.phase - a.phase)) {
    if (picked.length < 3 && picked.every(p => Math.abs(p.x - (c.x - 6)) > 36)) picked.push({ id: c.id, x: c.x - 6, y: c.y - 4 })
  }
  return picked
}

/** Shrinks long amounts so they stay inside the pot. */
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
