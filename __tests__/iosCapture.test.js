// iPhone capture: the background queue file and how queued, pasted and shared messages are counted.
import { planIngest } from '../src/services/IngestPlanner'
import { drainPendingCaptures, clearPendingCaptures } from '../src/services/PendingCaptures'
import { handleSharedText } from '../src/services/SmsIngest'
import { getSettings } from '../src/services/Settings'
import { setRegion } from '../src/regions'

const mockFiles = new Map() // 'dir/name' -> text
const mockUndeletable = new Set()

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
jest.mock('../src/services/SmsIngest', () => ({ handleSharedText: jest.fn() }))
jest.mock('../src/services/Settings', () => ({ getSettings: jest.fn() }))
jest.mock('../src/data/categories', () => ({ loadCategories: jest.fn(async () => {}) }))
jest.mock('expo-file-system', () => {
  class File {
    constructor (dir, name) { this.dir = dir.path; this.name = name }
    get key () { return `${this.dir}/${this.name}` }
    get exists () { return mockFiles.has(this.key) }
    async text () { return mockFiles.get(this.key) }
    async move (to) {
      if (to.exists) throw new Error('destination exists')
      mockFiles.set(to.key, mockFiles.get(this.key))
      mockFiles.delete(this.key)
    }

    delete () {
      if (mockUndeletable.has(this.name)) throw new Error('locked')
      mockFiles.delete(this.key)
    }
  }
  const directory = (path) => ({
    path,
    list: () => [...mockFiles.keys()].filter(k => k.startsWith(`${path}/`)).map(k => new File({ path }, k.slice(path.length + 1))),
  })
  return { File, Paths: { document: directory('doc'), appleSharedContainers: { 'group.com.decanode.outspend': directory('group') } } }
})

beforeAll(() => setRegion('IN'))
beforeEach(() => {
  mockFiles.clear()
  mockUndeletable.clear()
  jest.clearAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  getSettings.mockResolvedValue({ isOnboarded: true, region: 'IN' })
  handleSharedText.mockResolvedValue({ created: 1, merged: 0 })
})

const line = (text, at) => `${JSON.stringify({ text, at })}\n`
const QUEUE = 'group/pending-captures.jsonl'
const saved = () => handleSharedText.mock.calls.map(c => c[0])

describe('the background queue', () => {
  test('saves every message as a queued delivery with its arrival time, then removes the file', async () => {
    mockFiles.set(QUEUE, line('first', 1) + line('second', 2))
    expect(await drainPendingCaptures()).toBe(2)
    expect(handleSharedText.mock.calls).toEqual([['first', 1, { queued: true }], ['second', 2, { queued: true }]])
    expect(mockFiles.size).toBe(0)
  })

  test('a failed save keeps the batch, even when more messages arrive before the retry', async () => {
    mockFiles.set(QUEUE, line('first', 1) + line('second', 2))
    handleSharedText.mockRejectedValueOnce(new Error('disk full'))
    expect(await drainPendingCaptures()).toBe(1)
    expect(mockFiles.size).toBe(1)

    mockFiles.set(QUEUE, line('third', 3))
    handleSharedText.mockClear()
    handleSharedText.mockRejectedValue(new Error('disk full'))
    await drainPendingCaptures()
    const kept = [...mockFiles.values()].join('')
    for (const text of ['first', 'second', 'third']) expect(kept).toContain(text)

    handleSharedText.mockClear()
    handleSharedText.mockResolvedValue({ created: 1, merged: 0 })
    await drainPendingCaptures()
    expect(saved()).toEqual(expect.arrayContaining(['first', 'second', 'third']))
    expect(mockFiles.size).toBe(0)
  })

  test('a batch left by the earlier single-file version is not overwritten', async () => {
    mockFiles.set('group/pending-captures.processing.jsonl', line('old', 1))
    mockFiles.set(QUEUE, line('new', 2))
    await drainPendingCaptures()
    expect(saved().sort()).toEqual(['new', 'old'])
  })

  test('nothing is moved or removed before setup is finished', async () => {
    mockFiles.set(QUEUE, line('first', 1))
    getSettings.mockResolvedValue({ isOnboarded: false })
    expect(await drainPendingCaptures()).toBe(0)
    expect([...mockFiles.keys()]).toEqual([QUEUE])
    expect(handleSharedText).not.toHaveBeenCalled()
  })

  test('a message that was not saved (no result) is kept', async () => {
    mockFiles.set(QUEUE, line('first', 1))
    handleSharedText.mockResolvedValue(null)
    await drainPendingCaptures()
    expect(mockFiles.size).toBe(1)
  })

  test('two requests at once handle each message once', async () => {
    mockFiles.set(QUEUE, line('first', 1))
    await Promise.all([drainPendingCaptures(), drainPendingCaptures()])
    expect(saved()).toEqual(['first'])
  })

  test('a line added while the batch is being saved is read before the file is removed', async () => {
    mockFiles.set(QUEUE, line('first', 1))
    handleSharedText.mockImplementationOnce(async () => {
      const key = [...mockFiles.keys()][0]
      mockFiles.set(key, mockFiles.get(key) + line('late', 2))
      return { created: 1, merged: 0 }
    })
    await drainPendingCaptures()
    expect(saved()).toContain('late')
    expect(mockFiles.size).toBe(0)
  })

  test('delete all data removes every capture file in both folders and reports what stayed', async () => {
    mockFiles.set(QUEUE, line('a', 1))
    mockFiles.set('group/pending-captures.processing-5.jsonl', line('b', 2))
    mockFiles.set('doc/pending-captures.jsonl', line('c', 3))
    mockFiles.set('doc/other.txt', 'keep')
    expect(await clearPendingCaptures()).toEqual([])
    expect([...mockFiles.keys()]).toEqual(['doc/other.txt'])

    mockFiles.set(QUEUE, line('a', 1))
    mockUndeletable.add('pending-captures.jsonl')
    expect(await clearPendingCaptures()).toEqual(['pending-captures.jsonl'])
  })
})

describe('counting queued, pasted and shared messages', () => {
  const NOW = Date.UTC(2026, 9, 12, 9, 0)
  const MIN = 60000
  const PLAIN = 'Rs.20.00 spent on your card XX1234 at TEA STALL'
  const WITH_REF = 'Rs.250.00 debited from A/c XX1234 to SWIGGY UPI Ref 628374655123'

  const rows = []
  const capture = (body, at, queued = false) => {
    const plan = planIngest([{ sender: 'SHARED', body, timestamp: at, shared: true, queued }], { existing: rows })
    plan.creates.forEach(d => rows.push({ ...d, id: `row${rows.length}` }))
    return plan.creates[0] || null
  }
  beforeEach(() => { rows.length = 0 })

  test('the same wording again, days later, from the queue is a second purchase', () => {
    expect(capture(PLAIN, NOW, true)).toMatchObject({ is_deleted: false, dup_state: null })
    expect(capture(PLAIN, NOW + 3 * 24 * 60 * MIN, true)).toMatchObject({ is_deleted: false, dup_state: null })
  })

  test('the same wording minutes later is counted but flagged, never hidden', () => {
    capture(PLAIN, NOW, true)
    expect(capture(PLAIN, NOW + 4 * MIN, true)).toMatchObject({ is_deleted: false, dup_state: 'SUSPECT' })
  })

  test('retrying a queued message adds nothing', () => {
    capture(PLAIN, NOW, true)
    expect(capture(PLAIN, NOW, true)).toBeNull()
  })

  test('the same bank reference is one payment', () => {
    capture(WITH_REF, NOW, true)
    expect(capture(WITH_REF, NOW + 24 * 60 * MIN, true)).toBeNull()
    expect(capture(WITH_REF, NOW + 25 * 60 * MIN)).toBeNull()
  })

  test('pasting a message the queue already added changes nothing', () => {
    capture(PLAIN, NOW, true)
    expect(capture(PLAIN, NOW + 30 * MIN)).toBeNull()
  })

  test('a queued message that was already pasted is flagged for the user', () => {
    capture(PLAIN, NOW + 30 * MIN)
    expect(capture(PLAIN, NOW, true)).toMatchObject({ is_deleted: false, dup_state: 'SUSPECT', dup_of: 'row0' })
  })

  test('pasting twice still adds once', () => {
    capture(PLAIN, NOW)
    expect(capture(PLAIN, NOW + 60 * MIN)).toBeNull()
  })

  test('a queued cash withdrawal still goes to the cash pocket', () => {
    const draft = capture('Rs.2,000.00 withdrawn from A/c XX1234 at ATM', NOW, true)
    expect(draft).toMatchObject({ transfer: 'AUTO', to_account_id: 'POCKET', captured_via: 'SHARED' })
  })

  test('a queued message joins a hand-entered payment instead of counting it twice', () => {
    rows.push({ id: 'hand', source: 'MANUAL', type: 'DEBIT', amount: 20, timestamp: NOW, merchant: 'Tea Stall' })
    const plan = planIngest([{ sender: 'SHARED', body: PLAIN, timestamp: NOW + MIN, shared: true, queued: true }], { existing: [...rows] })
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates).toMatchObject([{ id: 'hand', patch: { source: 'VERIFIED_SMS' } }])
  })
})
