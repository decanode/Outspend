import { previousConfig, runSequence } from '../src/voyage/stage'

const leak = (stage) => ({ stage, size: 0.3, pressure: 0.6 })
const added = { stage: 4, size: 0.5, pressure: 0.7 }
const sealed = (i) => ({ name: 'sealed', leak: i })

describe('previousConfig', () => {
  it('puts the leak back at index 0 and 1', () => {
    const cfg = { tier: 3, leaks: [leak(1)] }
    expect(previousConfig(cfg, sealed(0)).leaks).toEqual([added, leak(1)])
    expect(previousConfig(cfg, sealed(1)).leaks).toEqual([leak(1), added])
    expect(cfg.leaks).toEqual([leak(1)]) // not changed in place
  })
  it('inserts in the middle', () => {
    const cfg = { leaks: [leak(0), leak(2)] }
    expect(previousConfig(cfg, sealed(1)).leaks).toEqual([leak(0), added, leak(2)].slice(0, 3))
  })
  it('clamps an index past the end', () => {
    expect(previousConfig({ leaks: [] }, sealed(2)).leaks).toEqual([added])
    expect(previousConfig({ leaks: [leak(1)] }, sealed(2)).leaks).toEqual([leak(1), added])
  })
  it('leaves three leaks alone', () => {
    const cfg = { leaks: [leak(0), leak(1), leak(2)] }
    expect(previousConfig(cfg, sealed(0))).toBe(cfg)
  })
  it('leaves other ceremonies and bad leaks alone', () => {
    const cfg = { leaks: [leak(1)] }
    expect(previousConfig(cfg, { name: 'launch' })).toBe(cfg)
    expect(previousConfig(cfg, { name: 'dryDock' })).toBe(cfg)
    for (const bad of [-1, 3, 1.5, undefined, 'a']) expect(previousConfig(cfg, { name: 'sealed', leak: bad })).toBe(cfg)
    expect(previousConfig(null, sealed(0))).toBeNull()
    expect(previousConfig(cfg, null)).toBe(cfg)
  })
})

describe('runSequence', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('runs items in order, one at a time', async () => {
    const log = []
    let active = 0
    let maxActive = 0
    const run = runSequence(['a', 'b', 'c'], (item, finish) => {
      active++; maxActive = Math.max(maxActive, active); log.push(item)
      setTimeout(() => { active--; finish() }, 100)
    })
    await jest.advanceTimersByTimeAsync(400)
    await run.promise
    expect(log).toEqual(['a', 'b', 'c'])
    expect(maxActive).toBe(1)
  })

  it('gives up on an item that never finishes', async () => {
    const log = []
    const run = runSequence(['a', 'b'], (item) => { log.push(item) }, { timeoutMs: 9000 })
    await jest.advanceTimersByTimeAsync(8999)
    expect(log).toEqual(['a'])
    await jest.advanceTimersByTimeAsync(1)
    expect(log).toEqual(['a', 'b'])
    await jest.advanceTimersByTimeAsync(9000)
    await run.promise
  })

  it('keeps going after an error', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const log = []
    const run = runSequence(['a', 'b'], (item, finish) => { log.push(item); if (item === 'a') throw new Error('x'); finish() })
    await run.promise
    expect(log).toEqual(['a', 'b'])
    spy.mockRestore()
  })

  it('ignores a second finish and can be cancelled', async () => {
    const log = []
    const run = runSequence(['a', 'b', 'c'], (item, finish) => { log.push(item); finish(); finish() })
    await run.promise
    expect(log).toEqual(['a', 'b', 'c'])

    const log2 = []
    const r2 = runSequence(['a', 'b'], (item) => { log2.push(item) })
    r2.cancel()
    await r2.promise
    expect(log2).toEqual(['a'])
  })

  it('handles an empty list', async () => {
    await runSequence([], () => { throw new Error('never') }).promise
    await runSequence(undefined, () => {}).promise
  })
})
