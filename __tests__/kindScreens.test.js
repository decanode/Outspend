// T16: I-L-3 guards for app-made passing-through rows, and the view helpers. All names are made up.
import { database } from '../src/db'
import { setRegion } from '../src/regions'
import { createTransaction, updateTransaction, previewRule, applyRuleToExisting } from '../src/data/transactions'
import { createRule } from '../src/data/rules'
import { setKind, setPayeeUsual, previewPayeeUsual } from '../src/data/kinds'
import { setTransferFlag } from '../src/data/transfers'
import { nameUnknownTransactionWithUndo, undoNaming } from '../src/data/naming'
import { mergeDuplicate, keepBothPayments, listOldDuplicateCandidates } from '../src/data/duplicates'
import { listAtmHistoryCandidates, applyAtmHistory, assignWithdrawalSource } from '../src/data/cash'
import { listReview, applyReview } from '../src/data/review'
import { toPlain, col } from '../src/data/util'
import { choosableKinds, KIND } from '../src/services/MoneyKind'
import { suggestionFor } from '../src/services/MerchantSuggest'
import { buildEntry } from '../src/services/EntryInput'
import { rowSubtitle } from '../src/services/ActivityView'
import { filterTransactions, DEFAULT_FILTERS } from '../src/services/LedgerFilter'
import {
  kindChoices, groupReview, toggleGroup, reviewEffect, reviewEffectText, periodKindNotes, moveTargets, earlierText,
} from '../src/services/KindView'
import { toDateInput } from '../src/utils/format'

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/Settings', () => {
  let state = {}
  return { getSettings: async () => state, updateSettings: async (p) => { state = { ...state, ...p }; return state } }
})

setRegion('IN')
beforeEach(() => database.write(() => database.unsafeResetDatabase()))

const DAY = 86400000
const NOW = Date.now() - DAY
const ATM = 'Rs 500 withdrawn at ATM from a/c XX0000'
const pay = (extra = {}) => createTransaction({ amount: 500, merchant: 'Person A', timestamp: NOW, source: 'SMS', category: 'Shopping', ...extra })
const read = async (id) => toPlain(await col('transactions').find(id))
const makePassRow = async (source) => {
  const row = await pay({ merchant: 'Swiggy', raw_text: ATM })
  await updateTransaction(row, { source })
  return row
}

describe('app-made passing-through rows are left alone', () => {
  test.each(['PASS', 'PASS_HAND'])('%s: rules, kinds, naming, switch and review', async (source) => {
    const row = await makePassRow(source)
    await updateTransaction(row, { needs_review: true })
    const before = await read(row.id)
    expect(choosableKinds(row)).toEqual([])
    expect(suggestionFor(before, { rules: [] })).toBeNull()
    expect(await listReview()).toEqual([])
    expect(await applyReview([{ id: row.id, proposed: {} }])).toEqual({ applied: 0, skipped: 1 })
    expect((await previewRule({ pattern: 'Swiggy', kind: 'TRANSFER' })).matching).toBe(0)
    const { rule } = await createRule({ pattern: 'Swiggy', mapped_merchant: 'Other name', category: 'Pets', kind: 'TRANSFER' }, { applyKindToPast: true })
    expect(await applyRuleToExisting(rule, { applyKind: true })).toBe(0)
    expect((await setKind(row, KIND.TRANSFER)).reason).toBe('pass_row')
    expect((await setKind(row, null)).reason).toBe('pass_row')
    expect((await setPayeeUsual(row, { category: 'Pets', remember: true })).reason).toBe('pass_row')
    expect(await previewPayeeUsual(row, KIND.TRANSFER)).toBeNull()
    await setTransferFlag(row, true)
    expect((await nameUnknownTransactionWithUndo(row, 'New name', 'Pets')).updated).toBe(0)
    await assignWithdrawalSource(row.id, 'acc')
    expect(await read(row.id)).toEqual(before)
  })

  test('duplicates and cash history never list or change them', async () => {
    const real = await pay({ merchant: 'Swiggy', raw_text: ATM })
    const made = await makePassRow('PASS_HAND')
    expect((await listAtmHistoryCandidates()).map(c => c.tx.id)).toEqual([real.id])
    expect(await applyAtmHistory([made.id])).toBe(0)
    const pairs = await listOldDuplicateCandidates()
    expect(pairs.some(p => [p.duplicate.id, p.original.id].includes(made.id))).toBe(false)
    expect((await mergeDuplicate(made.id, real.id)).reason).toBe('pass_row')
    expect((await mergeDuplicate(real.id, made.id)).reason).toBe('pass_row')
    expect((await keepBothPayments(made.id)).reason).toBe('pass_row')
  })

  test('a linked payment cannot become a cash move', async () => {
    const linked = await pay({ raw_text: ATM })
    await updateTransaction(linked, { pass_amount: 200 })
    expect(choosableKinds(linked)).not.toContain(KIND.CASH)
    expect(kindChoices(toPlain(linked)).map(c => c.kind)).toContain(KIND.TRANSFER)
    expect((await setKind(linked, KIND.CASH)).ok).toBe(false)
    expect((await setPayeeUsual(linked, { kind: KIND.CASH })).ok).toBe(false)
    expect(await listAtmHistoryCandidates()).toEqual([])
    expect(await applyAtmHistory([linked.id])).toBe(0)
    const withdrawal = await pay({ transfer: 'USER', to_account_id: 'pocket' })
    expect((await mergeDuplicate(linked.id, withdrawal.id)).reason).toBe('passing')
    expect((await read(linked.id)).to_account_id).toBeFalsy()
  })
})

describe('naming with a kind', () => {
  test('applies the kind and food sub-type, remembers on request, and undoes exactly', async () => {
    const tx = await pay({ category: null, needs_review: true, merchant: 'Person B' })
    const before = await read(tx.id)
    const { undo } = await nameUnknownTransactionWithUndo(tx, 'Person B', 'Food & Dining', { sub: 'dining', kind: KIND.LOAN, rememberKind: true })
    expect(await read(tx.id)).toMatchObject({ kind: 'LOAN', kind_source: 'USER', category_sub: 'dining' })
    expect((await col('merchant_rules').query().fetch())[0].kind).toBe('LOAN')
    await undoNaming(undo)
    const { updated_at: a, ...after } = await read(tx.id)
    const { updated_at: b, ...old } = before
    expect(after).toEqual(old)
    expect(await col('merchant_rules').query().fetchCount()).toBe(0)
  })

  test('earlier payments are counted without the payment itself', async () => {
    const tx = await pay()
    await pay({ timestamp: NOW - DAY })
    expect(await previewPayeeUsual(tx, KIND.TRANSFER)).toEqual({ matching: 1, kindChanges: 1 })
  })
})

describe('view helpers', () => {
  const draft = { mode: 'payment', direction: 'DEBIT', amount: '10', merchant: 'Shop A', category: 'Food & Dining', notes: '', tags: '' }
  const format = { now: Date.now(), decimal: '.', decimals: 2 }

  test('quick add carries a sub-type and a fitting kind only', () => {
    const d = { ...draft, date: toDateInput(Date.now()), sub: 'groceries', kind: 'INVEST', rememberKind: true }
    expect(buildEntry(d, {}, format).values).toMatchObject({ category_sub: 'groceries', kind: 'INVEST', rememberKind: true })
    const other = buildEntry({ ...d, category: 'Pets', kind: 'INCOME' }, {}, format).values
    expect(other.kind).toBeUndefined()
    expect(other.category_sub).toBeUndefined()
    expect(buildEntry({ ...d, sub: null, kind: null }, { category_sub: 'dining' }, format).values.category_sub).toBeNull()
  })

  test('rows label loans and income, and search finds a sub-type', () => {
    const row = { type: 'DEBIT', source: 'MANUAL', category: 'Food & Dining', category_sub: 'groceries', merchant: 'Shop A', amount: 5, timestamp: NOW }
    expect(rowSubtitle({ ...row, kind: 'LOAN' })).toContain('Loan payment')
    expect(rowSubtitle({ ...row, type: 'CREDIT' })).toContain('Income, not spending')
    expect(filterTransactions([row], { ...DEFAULT_FILTERS, query: 'groceries' })).toHaveLength(1)
  })

  const item = (id, kind, extra = {}) => ({
    id, confidence: 'suggest', row: { merchant: 'Broker A', amount: 100, type: 'DEBIT', ...extra },
    current: { kind: 'SPEND', category: null, sub: null }, proposed: { kind, category: null, sub: null },
  })

  test('review groups by payee and change, clear matches first, nothing chosen', () => {
    const groups = groupReview([item('a', 'INVEST'), item('b', 'INVEST'), { ...item('c', 'LOAN'), confidence: 'sure' }])
    expect(groups.map(g => [g.confidence, g.items.length])).toEqual([['sure', 1], ['suggest', 2]])
    const all = toggleGroup(new Set(), groups[1])
    expect([...all]).toEqual(['a', 'b'])
    expect(toggleGroup(all, groups[1]).size).toBe(0)
    expect(toggleGroup(new Set(['a']), groups[1]).size).toBe(2)
  })

  test('the effect on totals counts only what leaves spending, never a loan', () => {
    const effect = reviewEffect([item('a', 'INVEST', { my_share: 40 }), item('b', 'LOAN'), item('c', 'INVEST', { currency: 'USD' })])
    expect(effect).toMatchObject({ count: 3, spendingDown: 40, invested: 40, loan: 100, categoryChanges: 0 })
    expect(reviewEffectText(effect)).toContain('still inside spending')
    expect(reviewEffectText(reviewEffect([item('b', 'LOAN')]))).toContain('stays the same')
  })

  test('period notes show loan inside spending and invested apart', () => {
    const rows = ['LOAN', 'INVEST'].map((kind, i) => ({ id: `${i}`, type: 'DEBIT', amount: 100, timestamp: NOW, kind }))
    const notes = periodKindNotes(rows, { start: NOW - DAY, end: NOW + DAY })
    expect(notes.map(n => n.key)).toEqual(['loan', 'invested'])
    expect(periodKindNotes([], { start: 0, end: 1 })).toEqual([])
    expect(moveTargets('Pets').map(c => c.value)).not.toContain('Pets')
    expect(earlierText({ matching: 0, kindChanges: 0 })).toBeNull()
  })
})
