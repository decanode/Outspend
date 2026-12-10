jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))

import { createTransaction, updateTransaction, wipeAllData } from '../src/data/transactions'
import { nameUnknownTransactionWithUndo, undoNaming } from '../src/data/naming'
import { mergeDuplicateWithUndo, undoMerge } from '../src/data/duplicates'
import { createRule, fetchRules } from '../src/data/rules'
import { col, toPlain } from '../src/data/util'
import { buildSortQueue, sortSummary, likelyCategories } from '../src/services/SortQueue'
import { potLine, budgetInvite, flagNotes, workingRows, workingSteps, paydayLine, todaySpends } from '../src/services/TodayText'
import { safeToSpend } from '../src/services/SafeToSpend'

const DAY = 86400000
const NOW = new Date(2026, 10, 10, 15, 0).getTime()
const all = () => col('transactions').query().fetch()
const snapshot = async () => (await all()).map(t => {
  const { updated_at, ...rest } = toPlain(t)
  return rest
}).sort((a, b) => a.id.localeCompare(b.id))

const unknown = (extra = {}) => createTransaction({
  amount: 120, merchant: 'Unknown Vendor', type: 'DEBIT', needs_review: true,
  raw_text: 'Rs 120 paid to shop12@okbank by UPI', timestamp: NOW, ...extra,
})

beforeEach(async () => { await wipeAllData() })

describe('undo naming', () => {
  test('removes the rule and puts every renamed payment back', async () => {
    const first = await unknown()
    await unknown({ amount: 80, timestamp: NOW - DAY, category: 'Shopping' })
    await createTransaction({ amount: 50, merchant: 'Elsewhere', timestamp: NOW })
    const before = await snapshot()

    const { updated, undo } = await nameUnknownTransactionWithUndo(first, 'Corner Tea', 'Food & Dining')
    expect(updated).toBe(2)
    expect(await fetchRules()).toHaveLength(1)

    await undoNaming(undo)
    expect(await fetchRules()).toHaveLength(0)
    expect(await snapshot()).toEqual(before)
  })

  test('keeps older rules, and a payment captured with the new rule waits for a name again', async () => {
    await createRule({ pattern: 'someoneelse@bank', mapped_merchant: 'Other', category: null })
    const first = await unknown()
    const { undo } = await nameUnknownTransactionWithUndo(first, 'Corner Tea')
    const late = await createTransaction({ amount: 30, merchant: 'Corner Tea', raw_text: 'Rs 30 paid to shop12@okbank', timestamp: NOW })
    await updateTransaction(late, { merchant_rule_id: undo.ruleId })

    await undoNaming(undo)
    expect((await fetchRules()).map(r => r.mapped_merchant)).toEqual(['Other'])
    expect(toPlain(late)).toMatchObject({ merchant: 'Unknown Vendor', needs_review: true, merchant_rule_id: null })
    expect(toPlain(first)).toMatchObject({ merchant: 'Unknown Vendor', needs_review: true })
  })

  test('without a stable pattern only that payment changes and comes back', async () => {
    const tx = await unknown({ raw_text: 'Rs 120 debited' })
    const before = await snapshot()
    const { updated, undo } = await nameUnknownTransactionWithUndo(tx, 'Auto')
    expect([updated, undo.ruleId]).toEqual([1, null])
    await undoNaming(undo)
    expect(await snapshot()).toEqual(before)
  })

  test('an empty name changes nothing', async () => {
    const tx = await unknown()
    expect(await nameUnknownTransactionWithUndo(tx, '  ')).toEqual({ updated: 0, undo: null })
  })
})

describe('undo "same payment"', () => {
  test('flags the pair again and returns moved links', async () => {
    const original = await createTransaction({ amount: 200, merchant: 'Shop', timestamp: NOW })
    const second = await createTransaction({ amount: 200, merchant: 'Shop', timestamp: NOW + 1000 })
    await updateTransaction(second, { dup_state: 'SUSPECT', dup_of: original.id })
    const refund = await createTransaction({ amount: 200, merchant: 'Shop', type: 'REFUND', timestamp: NOW + 2000 })
    await updateTransaction(refund, { linked_transaction_id: second.id })
    const before = await snapshot()

    const result = await mergeDuplicateWithUndo(second.id, original.id)
    expect(result.ok).toBe(true)
    expect(refund.linked_transaction_id).toBe(original.id)

    await undoMerge(result.undo)
    expect(await snapshot()).toEqual(before)
  })
})

describe('sort queue', () => {
  const row = (id, extra) => ({ id, amount: 100, type: 'DEBIT', timestamp: NOW, merchant: 'Unknown Vendor', ...extra })

  test('double payments first, then names newest first; deleted partners are ignored', () => {
    const queue = buildSortQueue([
      row('a', { needs_review: true, timestamp: NOW - DAY }),
      row('b', { needs_review: true, dup_state: 'SUSPECT', dup_of: 'c' }),
      row('c'),
      row('d', { dup_state: 'SUSPECT', dup_of: 'gone' }),
      row('e', { needs_review: true, is_deleted: true }),
    ])
    expect(queue.map(c => c.key)).toEqual(['dup:b', 'name:b', 'name:a'])
    expect(sortSummary(queue)).toEqual({ count: 2, unnamed: 2, duplicates: 1 })
  })

  test('likely categories: message keyword, then similar past payments, then defaults', () => {
    const history = [
      row('h1', { category: 'Healthcare', amount: 110, merchant: 'Chemist' }),
      row('h2', { category: 'Housing', amount: 9000, merchant: 'Landlord' }),
    ]
    const picks = likelyCategories(row('x', { raw_text: 'paid for petrol' }), history, NOW)
    expect(picks).toEqual(['Transport', 'Healthcare', 'Housing'])
    expect(likelyCategories(row('y'), [], NOW)).toEqual(['Food & Dining', 'Transport', 'Shopping'])
  })
})

describe('today wording', () => {
  const budget = [{ id: 'b', category: 'ALL', amount: 3000 }]
  const spend = (amount, daysAgo = 0) => ({ id: `s${amount}-${daysAgo}`, amount, type: 'DEBIT', merchant: 'Shop', timestamp: NOW - daysAgo * DAY })
  const run = (txs, budgets = budget) => safeToSpend({ txs, budgets, now: NOW })
  const shaming = /overspen|too much|bad|fail|careless/i

  test('every mood has a plain line', () => {
    const lines = {
      track: potLine(run([spend(100, 3)])),
      today: potLine(run([spend(100, 9), spend(500)])),
      pace: potLine(run([spend(2500, 3)])),
      empty: potLine(run([spend(3000, 3)])),
      over: potLine(run([spend(3500, 3)])),
    }
    expect(lines.track).toContain('You are on track.')
    expect(lines.today).toContain("Today's share is used up.")
    expect(lines.today).toContain('past today')
    expect(lines.pace).toContain('Go gently')
    expect(lines.empty).toContain('Nothing left to spend')
    expect(lines.over).toContain('past the plan')
    for (const line of Object.values(lines)) expect(line).not.toMatch(shaming)
  })

  test('no basis: an invite instead of a number', () => {
    const result = run([spend(100)], [])
    expect(result.available).toBe(false)
    expect(budgetInvite(result, null)).toContain('Set a monthly budget')
    expect(budgetInvite(run([], [{ id: 'c', category: 'Shopping', amount: 10 }]), null)).toContain('single categories')
  })

  test('late salary and partial history notes use the result', () => {
    const base = run([spend(100)])
    const notes = flagNotes({ ...base, flags: { salaryLate: true, lateHorizonDays: 7, partialPeriod: false } })
    expect(notes[0]).toContain('next 7 days')
    expect(flagNotes(base)[0]).toContain('Payments are tracked from')
  })

  test('the working is three steps that add up', () => {
    const r = run([spend(100, 3), spend(40)])
    const [free, left, today] = workingSteps(r)
    const n = (row) => Number(row.value.replace(/[^0-9.]/g, ''))
    expect(n(free.rows[free.rows.length - 1])).toBe(r.spendable)
    expect(n(left.rows[0]) - n(left.rows[1])).toBeCloseTo(n(left.rows[2]), 2)
    expect(n(left.rows[2])).toBe(r.left)
    expect(n(today.rows[0]) - n(today.rows[1])).toBe(n(today.rows[2]))
    expect(n(today.rows[2])).toBe(r.safeToday)
    expect(potLine(r)).toContain('a day')
  })

  test('working rows and payday', () => {
    expect(workingRows(run([spend(100, 3)])).map(r => r.label)).toContain('Your overall budget')
    expect([paydayLine(null), paydayLine({ daysUntil: 11 })]).toEqual([null, null])
    expect(paydayLine({ daysUntil: 1 })).toBe('Payday is tomorrow')
  })

  test("today's spends: transfers and income left out, foreign payments listed", () => {
    const rows = todaySpends([
      spend(100),
      { ...spend(40), id: 'in', type: 'CREDIT' },
      { ...spend(70), id: 'move', transfer: 'AUTO' },
      { ...spend(9), id: 'abroad', currency: 'JPY' },
      spend(60, 1),
    ], new Date(2026, 10, 10).getTime(), new Date(2026, 10, 11).getTime())
    expect(rows.map(r => r.t.id).sort()).toEqual(['abroad', 's100-0'])
  })
})
