// Pure helpers for the voyage stage: the scene config before a ceremony, and a queue that runs items one at a time.

const MAX_LEAKS = 3

/**
 * The scene config as it was before a ceremony. A 'sealed' ceremony needs the leak still there at stage 4,
 * so it is put back at item.leak. Every other ceremony leaves the config as it is.
 */
export const previousConfig = (config, item) => {
  if (!config || !item || item.name !== 'sealed') return config
  const at = item.leak
  if (!Number.isInteger(at) || at < 0 || at > 2) return config
  const leaks = Array.isArray(config.leaks) ? config.leaks : []
  if (leaks.length >= MAX_LEAKS) return config
  const index = Math.min(at, leaks.length)
  const next = leaks.slice()
  next.splice(index, 0, { stage: 4, size: 0.5, pressure: 0.7 })
  return { ...config, leaks: next }
}

export const DEFAULT_ITEM_TIMEOUT = 9000

/**
 * Runs items one after another. `start(item, finish)` begins an item and calls finish() when it is done; if it
 * never does, the item is given up after timeoutMs and the queue moves on. An error in start also moves on.
 * Returns { promise, cancel }: the promise resolves when the queue ends (or is cancelled), and never rejects.
 */
export const runSequence = (items, start, { timeoutMs = DEFAULT_ITEM_TIMEOUT, onItemDone } = {}) => {
  let cancelled = false
  let release = null
  let timer = null
  const stopTimer = () => { if (timer !== null) { clearTimeout(timer); timer = null } }

  const runOne = (item) => new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      stopTimer()
      release = null
      resolve()
    }
    release = finish
    timer = setTimeout(finish, timeoutMs)
    try { start(item, finish) } catch (e) { console.error('A voyage step failed', e); finish() }
  })

  const promise = (async () => {
    for (const item of items || []) {
      if (cancelled) break
      await runOne(item)
      if (onItemDone) { try { onItemDone(item) } catch { /* never stops the queue */ } }
    }
  })()

  return {
    promise,
    cancel: () => { cancelled = true; if (release) release() },
  }
}
