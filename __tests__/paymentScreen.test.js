// T19: what the payment screen's small editors save, and that Undo puts back exactly what was there.
// All names and amounts are made up.
import { database } from '../src/db'
import { setRegion } from '../src/regions'
import { createTransaction, updateTransaction, attachReceipt } from '../src/data/transactions'
import { setSplits, clearSplits, settleSplit, fetchSplitsFor } from '../src/data/splits'
import { setKind, setPayeeUsual } from '../src/data/kinds'
import { createRule } from '../src/data/rules'
import { reconcileTransfers } from '../src/data/transfers'
import { savePaymentPatch, trackEdit, undoEdit } from '../src/data/paymentEdits'
import { toPlain, col } from '../src/data/util'
import { editPatch, amountAgainstSplit, rowsFor, sourceValue, transferNote, owedText } from '../src/services/PaymentScreen'
import { KIND } from '../src/services/MoneyKind'
import { UNKNOWN_VENDOR } from '../src/services/RuleEngine'

jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))
jest.mock('../src/services/Settings', () => {
  let state = {}
  return { getSettings: async () => state, updateSettings: async (p) => { state = { ...state, ...p }; return state } }
})

setRegion('IN')
beforeEach(() => database.write(() => database.unsafeResetDatabase()))

const NOW = new Date(2026, 5, 20, 18, 0).getTime()
const WHEN = new Date(2026, 5, 10, 9, 30).getTime()
const format = { now: NOW, decimal: '.', decimals: 2 }
const comma = { now: NOW, decimal: ',', decimals: 2 }
const stored = {
  id: 'x1', amount: 450.5, type: 'DEBIT', merchant: 'Sample Cafe', category: 'Food & Dining', category_sub: null,
  timestamp: WHEN, account_id: 'acc1', card_id: null, notes: 'lunch', tags: 'work', needs_review: false,
}
const make = (fields = {}) => createTransaction({ amount: 900, merchant: 'Sample Cafe', type: 'DEBIT', timestamp: WHEN, ...fields })
const fresh = async (tx) => toPlain(await col('transactions').find(tx.id))
const splitRows = async (tx) => (await fetchSplitsFor(tx.id)).map(s => [s.id, s.person, s.amount, s.is_settled]).sort()

describe('editPatch', () => {
  test('writes only what changed, so account, time and other fields stay', () => {
    expect(editPatch(stored, 'amount', { amount: '500', direction: 'DEBIT' }, format)).toEqual({ patch: { amount: 500 } })
    expect(editPatch(stored, 'name', { merchant: 'Corner Shop' }, format)).toEqual({ patch: { merchant: 'Corner Shop' } })
    expect(editPatch(stored, 'name', { merchant: '  ' }, format)).toEqual({ patch: { merchant: UNKNOWN_VENDOR } })
    expect(editPatch(stored, 'note', { notes: 'lunch', tags: 'Work, Trip' }, format)).toEqual({ patch: { tags: 'work,trip' } })
    expect(editPatch(stored, 'date', { date: '2026-06-10' }, format)).toEqual({ patch: {} })
    expect(editPatch(stored, 'source', { accountId: null, cardId: 'card1' }, format))
      .toEqual({ patch: { account_id: null, card_id: 'card1', link_source: 'USER' } }) // N21: a hand-picked account stays
  })

  test('a decimal comma is read as a decimal, and an untouched amount is not rounded', () => {
    expect(editPatch(stored, 'amount', { amount: '12,5' }, comma)).toEqual({ patch: { amount: 12.5 } })
    expect(editPatch(stored, 'amount', {}, comma)).toEqual({ patch: {} })
  })

  test('refuses a zero amount and a future date; an odd stored time does not block other edits', () => {
    expect(editPatch(stored, 'amount', { amount: '0' }, format).error).toBeTruthy()
    expect(editPatch(stored, 'date', { date: '2026-06-21' }, format).error).toBeTruthy()
    expect(editPatch({ ...stored, timestamp: NOW + 3 * 86400000 }, 'name', { merchant: 'A shop' }, format).patch)
      .toEqual({ merchant: 'A shop' })
  })

  test('a refund stays a refund unless it is turned into spending', () => {
    const refund = { ...stored, type: 'REFUND', category: null, card_id: 'card1', account_id: null }
    expect(editPatch(refund, 'amount', { amount: '20', direction: 'CREDIT' }, format)).toEqual({ patch: { amount: 20 } })
    expect(editPatch(refund, 'amount', { direction: 'DEBIT' }, format).patch).toEqual({ type: 'DEBIT' })
  })

  test('turning spending into income drops the spending category and a card link', () => {
    const onCard = { ...stored, account_id: null, card_id: 'card1' }
    expect(editPatch(onCard, 'amount', { direction: 'CREDIT' }, format).patch).toEqual({ type: 'CREDIT', category: null, card_id: null })
  })

  test('a saved edit counts as reviewed', () => {
    expect(editPatch({ ...stored, needs_review: true }, 'name', {}, format).patch).toEqual({ needs_review: false })
  })
})

describe('rows and wording', () => {
  test('transfers and cash moves have no category, and no new split', () => {
    expect(rowsFor(stored)).toEqual({ category: true, split: true })
    expect(rowsFor({ ...stored, kind: KIND.TRANSFER })).toEqual({ category: false, split: false })
    expect(rowsFor({ ...stored, kind: KIND.TRANSFER, my_share: 10 }).split).toBe(true)
    expect(rowsFor({ ...stored, type: 'CREDIT', category: null })).toEqual({ category: true, split: false })
  })

  test('account names, transfer notes and what is owed', () => {
    expect(sourceValue(stored, [{ id: 'acc1', name: 'Savings' }], [])).toBe('Savings')
    expect(sourceValue({ ...stored, account_id: null, last4: '0000' }, [], [])).toBe('••0000')
    expect(transferNote({ ...stored, kind: KIND.TRANSFER, kind_source: 'USER' })).toContain('you marked it')
    expect(transferNote({ ...stored, transfer: 'AUTO' })).toContain('detected')
    expect(transferNote(stored)).toBeNull()
    expect(owedText({ personOwes: 0, youOwe: 0 })).toBe('Nothing is still owed')
    expect(owedText({ personOwes: 5, youOwe: 0 })).toContain('Still owed to you')
  })
})

describe('amount of a split payment (I-T8-3)', () => {
  test('parts stay and your share takes the change', () => {
    const tx = { amount: 900, my_share: 300 }
    expect(amountAgainstSplit(tx, [{ amount: 600 }], 1000)).toEqual({ ok: true, share: 400 })
    expect(amountAgainstSplit(tx, [{ amount: 600 }], 500)).toEqual({ ok: false, others: 600 })
    expect(amountAgainstSplit(tx, [], 700)).toEqual({ ok: true, share: 100 })
    expect(amountAgainstSplit({ amount: 900 }, [], 5)).toEqual({ ok: true })
  })

  test('saving updates the share, refuses too small an amount, and refuses money received', async () => {
    const tx = await make()
    await setSplits(tx, [{ person: 'Asha', amount: 600 }])
    expect(await savePaymentPatch(tx, { amount: 500 })).toMatchObject({ ok: false, reason: 'parts', others: 600 })
    expect(await savePaymentPatch(tx, { type: 'CREDIT' })).toMatchObject({ ok: false, reason: 'split' })
    expect(await fresh(tx)).toMatchObject({ amount: 900, my_share: 300, type: 'DEBIT' })
    expect(await savePaymentPatch(tx, { amount: 700 })).toEqual({ ok: true })
    expect(await fresh(tx)).toMatchObject({ amount: 700, my_share: 100 })
  })
})

describe('Undo', () => {
  const roundTrip = async (tx, write, settle) => {
    const before = await fresh(tx)
    const { undo } = await trackEdit(tx, write, settle)
    expect(await undoEdit(undo)).toEqual({ ok: true })
    expect(await fresh(tx)).toEqual(before)
  }

  test('puts back an amount edit with its share', async () => {
    const tx = await make({ account_id: 'acc1', category: 'Food & Dining' })
    await setSplits(tx, [{ person: 'Asha', amount: 600 }])
    await roundTrip(tx, () => savePaymentPatch(tx, { amount: 1200 }))
  })

  test('puts back a kind, a category and a receipt', async () => {
    const tx = await make()
    await roundTrip(tx, () => setKind(tx, KIND.INVEST))
    await roundTrip(tx, () => updateTransaction(tx, { category: 'Food & Dining', category_sub: null }))
    await roundTrip(tx, () => attachReceipt(tx, 'file:///made-up.jpg'))
  })

  test('puts back split rows, also settled ones, after a change or a removal', async () => {
    const tx = await make()
    await setSplits(tx, [{ person: 'Asha', amount: 100 }, { person: 'Ravi', amount: 200 }])
    await settleSplit((await fetchSplitsFor(tx.id)).find(s => s.person === 'Asha'))
    const rows = await splitRows(tx)
    await roundTrip(tx, () => setSplits(tx, [{ person: 'Meena', amount: 50 }]))
    expect(await splitRows(tx)).toEqual(rows)
    await roundTrip(tx, () => clearSplits(tx))
    expect(await splitRows(tx)).toEqual(rows)
  })

  test('also takes back a transfer pairing the change caused', async () => {
    const other = await make({ amount: 700, type: 'CREDIT', merchant: 'Own account', account_id: 'acc2', raw_text: 'credited' })
    const tx = await make({ amount: 100, account_id: 'acc1', raw_text: 'debited' })
    let paired = 0
    const { undo } = await trackEdit(tx, () => savePaymentPatch(tx, { amount: 700 }),
      async () => { paired = await reconcileTransfers(3650) })
    expect(paired).toBe(2)
    expect(await undoEdit(undo)).toEqual({ ok: true })
    expect((await fresh(tx)).transfer || null).toBeNull()
    expect((await fresh(other)).transfer || null).toBeNull()
  })

  test('leaves everything alone when something changed again', async () => {
    const tx = await make()
    const { undo } = await trackEdit(tx, () => savePaymentPatch(tx, { merchant: 'First name' }))
    await updateTransaction(tx, { merchant: 'Second name' })
    expect(await undoEdit(undo)).toEqual({ ok: false, reason: 'changed' })
    expect((await fresh(tx)).merchant).toBe('Second name')
  })

  test('offers none for a refused change or one that created a cash pocket', async () => {
    const tx = await make()
    expect((await trackEdit(tx, () => setSplits(tx, [{ person: 'Asha', amount: 5000 }]))).undo).toBeNull()
    expect((await trackEdit(tx, () => setKind(tx, KIND.CASH))).undo).toBeNull()
  })
})

test('remembering only a category never writes the saved kind onto earlier payments', async () => {
  const earlier = await make()
  await createRule({ pattern: 'Sample Cafe', mapped_merchant: 'Sample Cafe', kind: KIND.INVEST }, { applyToPast: false })
  const tx = await make()
  await setPayeeUsual(tx, { category: 'Food & Dining', remember: true, applyToPast: true })
  expect(await fresh(earlier)).toMatchObject({ category: 'Food & Dining', kind: null })
})
