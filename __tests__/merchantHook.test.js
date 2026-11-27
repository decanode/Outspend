// The merchant list in the app and the old-payment review. All people, accounts and messages are made up.
jest.mock('../src/db', () => ({ database: require('./dbHarness').makeDatabase() }))

import { database } from '../src/db'
import { planIngest } from '../src/services/IngestPlanner'
import { suggestionFor } from '../src/services/MerchantSuggest'
import { matchMerchant } from '../src/services/MerchantMatcher'
import { ingestMessages } from '../src/services/TransactionManager'
import { createTransaction, updateTransaction, wipeAllData } from '../src/data/transactions'
import { createRule } from '../src/data/rules'
import { listReview, applyReview, undoReview, reviewUndoInfo } from '../src/data/review'
import { toPlain, col } from '../src/data/util'
import { setRegion } from '../src/regions'
import { setCategoryDefs } from '../src/constants/categories'
import { resetSettings } from '../src/services/Settings'

const T0 = Date.now() - 3600 * 1000
const debit = (payee, extra = '') => `Rs.500.00 debited from A/c XX0000 to ${payee} on 04-10-26.${extra} UPI Ref 000111222333`
const msg = (body, ts = T0) => ({ sender: 'VM-HDFCBK', body, timestamp: ts })
const plan = (body, ctx = {}) => planIngest([msg(body)], ctx).creates[0]

beforeEach(async () => { setRegion('IN'); setCategoryDefs([]); await wipeAllData(); await resetSettings() })

describe('matcher tightening', () => {
  const match = (input) => matchMerchant({ region: 'IN', type: 'DEBIT', ...input })

  test.each([['Jio'], ['JIO 000111'], ['Oyo'], ['Gaana']])('a bare ambiguous word is only a suggestion: %s', (payee) => {
    expect(match({ payee }).confidence).toBe('suggest')
  })

  test.each([['jio@examplebank'], ['oyo@ybl']])('also as the whole UPI id: %s', (vpa) => {
    expect(match({ vpa }).confidence).toBe('suggest')
    expect(match({ text: `Rs.100 debited; ${vpa} credited` }).confidence).toBe('suggest')
  })

  test.each([
    [{ payee: 'Jio Prepaid' }],
    [{ payee: 'Jio India' }],
    [{ payee: 'RAZORPAY*OYO' , text: 'Rs.100 paid for hotel booking' }],
    [{ payee: 'Jio', text: 'Rs.100 paid to Jio for recharge' }],
    [{ payee: 'Oyo Rooms' }],
    [{ payee: 'Jio', vpa: 'jio@examplebank' }],
  ])('another clue makes it sure: %j', (input) => {
    expect(match(input).confidence).toBe('sure')
  })

  test.each([['Jio Madeupson'], ['Oyo Placeholder'], ['Gaana Fictus'], ['Jioraj'], ['constructor']])('near miss: %s', (payee) => {
    expect(match({ payee })).toBeNull()
  })

  test('advert text after a footer is not a clue', () => {
    expect(match({ payee: 'Jio', text: 'Rs.100 paid to Jio. Get a recharge offer' }).confidence).toBe('suggest')
  })
})

describe('new captures', () => {
  test('a sure match applies kind without renaming the payee', () => {
    const d = plan(debit('ZERODHA BROKING'))
    expect([d.kind, d.kind_source]).toEqual(['INVEST', 'LIST'])
    expect(d.merchant.toLowerCase()).toContain('zerodha broking')
  })

  test('a sure match sets category and food sub-type, and stores no SPEND kind', () => {
    const d = plan(debit('SWIGGY'))
    expect([d.category, d.category_sub, d.kind]).toEqual(['Food & Dining', 'delivery', null])
  })

  test("the user's rule wins over the list", () => {
    const d = plan(debit('ZERODHA BROKING'), { rules: [{ id: 'r', pattern: 'zerodha', mapped_merchant: 'Demo', category: 'Other' }] })
    expect([d.category, d.kind, d.merchant]).toEqual(['Other', null, 'Demo'])
  })

  test('a suggestion is not applied', () => {
    const d = plan(debit('GROWW'))
    expect(d.kind).toBeNull()
    expect(suggestionFor({ ...d, id: 'x' })).toMatchObject({ confidence: 'suggest', proposed: { kind: 'INVEST' } })
  })

  test('a sure match from the message alone still asks for a name', () => {
    const d = plan('Rs.500.00 debited from A/c XX0000 towards your SIP on 04-10-26. Ref 000111222333')
    expect([d.merchant, d.needs_review, d.kind]).toEqual(['Unknown Vendor', true, 'INVEST'])
  })

  test('cash withdrawals and card bill payments keep their own rules', () => {
    const atm = plan('Rs.2000.00 withdrawn from ATM using A/c XX0000 on 04-10-26')
    expect([atm.kind, atm.transfer]).toEqual([null, 'AUTO'])
    const bill = plan('Rs.900.00 debited from A/c XX0000 towards your Credit Card payment on 04-10-26')
    expect([bill.kind, bill.transfer]).toEqual([null, 'AUTO'])
  })

  test('outside India nothing changes', () => {
    setRegion('GB')
    expect(suggestionFor({ type: 'DEBIT', merchant: 'Zerodha', source: 'SMS' })).toBeNull()
  })

  test('a hidden category is not applied', () => {
    setCategoryDefs([{ value: 'Food & Dining', name: 'Food', is_hidden: true }])
    expect(suggestionFor({ type: 'DEBIT', merchant: 'Swiggy', source: 'SMS' })).toBeNull()
  })

  test("a bank message merged into a hand entry keeps the user's category", () => {
    const entry = { id: 'm', amount: 500, type: 'DEBIT', timestamp: T0, source: 'MANUAL', merchant: 'Demo', category: 'Other' }
    const out = planIngest([msg(debit('ZERODHA BROKING'))], { existing: [{ ...entry }] })
    expect(out.updates[0].patch.kind).toBeUndefined()
    expect(out.updates[0].patch.category).toBeUndefined()
    const blank = planIngest([msg(debit('ZERODHA BROKING'))], { existing: [{ ...entry, category: null }] })
    expect(blank.updates[0].patch.kind).toBe('INVEST')
  })
})

describe('protections', () => {
  const row = { type: 'DEBIT', merchant: 'Zerodha', source: 'SMS', created_at: 1, updated_at: 1 }

  test.each([
    [{ kind_source: 'USER' }], [{ kind: 'SPEND', kind_source: 'RULE' }], [{ transfer: 'USER' }], [{ transfer: 'AUTO' }],
    [{ transfer: 'NOT' }], [{ to_account_id: 'cash' }], [{ merchant_rule_id: 'r' }], [{ type: 'CREDIT' }],
    [{ is_deleted: true }], [{ raw_text: 'Rs.100 paid towards your Credit Card payment' }],
  ])('no change for %j', (extra) => {
    expect(suggestionFor({ ...row, ...extra })).toBeNull()
  })

  test('a category on an edited or hand-entered row is never replaced', () => {
    const food = { ...row, merchant: 'Netflix', category: 'Other' }
    expect(suggestionFor(food).proposed.category).toBe('Entertainment')
    expect(suggestionFor({ ...food, updated_at: 2 })).toBeNull()
    expect(suggestionFor({ ...food, source: 'MANUAL' })).toBeNull()
  })

  test('a stored value in the same group is not rewritten', () => {
    expect(suggestionFor({ ...row, merchant: 'Netflix', category: 'Entertainment' })).toBeNull()
  })
})

describe('old-payment review', () => {
  const old = (merchant, extra = {}) => createTransaction({ amount: 500, merchant, type: 'DEBIT', timestamp: T0, ...extra })
  const read = async (id) => toPlain(await col('transactions').find(id))
  const fields = (t) => [t.kind || null, t.kind_source || null, t.category || null, t.category_sub || null, t.updated_at]
  const past = (tx) => database.write(() => tx.update(r => { r.updated_at = 1000 }))

  test('listing writes nothing and preselects nothing', async () => {
    const a = await old('Zerodha'); const b = await old('Groww'); await old('Quillon Fictus')
    const before = [fields(await read(a.id)), fields(await read(b.id))]
    const items = await listReview()
    expect(items.map(i => i.confidence).sort()).toEqual(['suggest', 'sure'])
    expect(items.some(i => 'selected' in i)).toBe(false)
    expect(await applyReview([])).toEqual({ applied: 0, skipped: 0 })
    expect([fields(await read(a.id)), fields(await read(b.id))]).toEqual(before)
    expect(await reviewUndoInfo()).toBeNull()
  })

  test('applies only the chosen items and undoes them exactly', async () => {
    const a = await old('Zerodha'); const b = await old('Swiggy'); const c = await old('Netflix')
    for (const t of [a, b, c]) await past(t)
    const before = [fields(await read(a.id)), fields(await read(b.id)), fields(await read(c.id))]
    const items = (await listReview()).filter(i => i.id !== c.id)
    const batch = jest.spyOn(database, 'batch')
    expect(await applyReview(items)).toEqual({ applied: 2, skipped: 0 })
    expect(batch).toHaveBeenCalledTimes(1)
    batch.mockRestore()
    expect(fields(await read(a.id)).slice(0, 2)).toEqual(['INVEST', 'USER'])
    expect(fields(await read(b.id)).slice(0, 4)).toEqual([null, null, 'Food & Dining', 'delivery'])
    expect(fields(await read(c.id))).toEqual(before[2])
    expect((await reviewUndoInfo()).count).toBe(2)
    // The journal is read from the database each time, so a restart loses nothing.
    expect(await database.adapter.getLocal('review_undo')).toContain(a.id)
    expect(await undoReview()).toEqual({ restored: 2, skipped: 0 })
    expect([fields(await read(a.id)), fields(await read(b.id)), fields(await read(c.id))]).toEqual(before)
    expect(await undoReview()).toEqual({ restored: 0, skipped: 0 })
  })

  test('undo keeps what the user changed afterwards', async () => {
    const a = await old('Zerodha'); const b = await old('Swiggy')
    await applyReview(await listReview())
    await updateTransaction(await col('transactions').find(a.id), { kind: 'SPEND', kind_source: 'USER' })
    expect(await undoReview()).toEqual({ restored: 1, skipped: 1 })
    expect((await read(a.id)).kind).toBe('SPEND')
    expect((await read(b.id)).category).toBeNull()
  })

  test('applies are undone newest first', async () => {
    await old('Zerodha'); await old('Swiggy')
    const [first, second] = await listReview()
    await applyReview([first]); await applyReview([second])
    await undoReview()
    expect((await listReview()).map(i => i.id)).toEqual([second.id])
    await undoReview()
    expect(await listReview()).toHaveLength(2)
  })

  test('an item the user changed or ruled on since the preview is skipped', async () => {
    const a = await old('Zerodha'); await old('Swiggy')
    const items = await listReview()
    await updateTransaction(await col('transactions').find(a.id), { kind: 'SPEND', kind_source: 'USER' })
    await createRule({ pattern: 'swiggy', mapped_merchant: 'Swiggy' }, { applyToPast: false })
    expect(await applyReview(items)).toEqual({ applied: 0, skipped: 2 })
    expect(await listReview()).toEqual([])
  })

  test('a failed write changes nothing and leaves no undo', async () => {
    await old('Zerodha')
    const batch = jest.spyOn(database.adapter, 'batch').mockRejectedValueOnce(new Error('disk'))
    await expect(applyReview(await listReview())).rejects.toThrow('disk')
    batch.mockRestore()
    expect(await database.localStorage.get('review_undo')).toEqual([])
  })

  test('erasing all data erases the undo journal', async () => {
    await old('Zerodha')
    await applyReview(await listReview())
    await wipeAllData()
    expect(await reviewUndoInfo()).toBeNull()
  })

  test('captured payments are stored with the list kind', async () => {
    await ingestMessages([msg(debit('ZERODHA BROKING'))])
    const [t] = await col('transactions').query().fetch()
    expect([t.kind, t.kind_source]).toEqual(['INVEST', 'LIST'])
    expect(await listReview()).toEqual([])
  })
})
