import { setRegion, formatMoney } from '../src/regions'
import {
  rolesFor, presetRole, prefillSplit, checkSplit, restText, needsNoAccountWarning, hasUnplacedBorrowing, recordFormError,
  netLines, nextStep, splitRecords, legView, suggestionRoles, dueLines, heldNote, recordIdsFor, deletedMessage,
  splitRefusedText, failText, EMPTY_SUMMARY,
} from '../src/services/PassView'
import { summarise, dueSoon } from '../src/services/PassThrough'

setRegion('IN')

const day = (n) => new Date(2026, 9, n, 12).getTime()
const record = (extra = {}) => ({ id: 'r1', title: 'Loan for Asha', created_at: 1, ...extra })
const leg = (role, principal, extra = 0, more = {}) => ({
  id: `${role}${principal}`, record_id: 'r1', role, principal, extra, at: day(1), active: true, problem: null, txId: null, is_hand: true, ...more,
})
const state = (legs, extra) => summarise(record(extra), legs)

describe('roles and amounts', () => {
  test('the role follows the payment direction', () => {
    expect(rolesFor('DEBIT')).toEqual(['LENT', 'REPAID'])
    expect(rolesFor('CREDIT')).toEqual(['BORROWED', 'RETURNED'])
    expect(rolesFor('REFUND')).toEqual(['BORROWED', 'RETURNED'])
    expect(presetRole('DEBIT')).toBe('LENT')
    expect(presetRole('CREDIT')).toBe('BORROWED')
    const passedOn = state([leg('BORROWED', 5000), leg('LENT', 5000)])
    expect(presetRole('DEBIT', passedOn)).toBe('REPAID')
    expect(presetRole('CREDIT', passedOn)).toBe('RETURNED')
    expect(presetRole('DEBIT', state([leg('BORROWED', 5000)]))).toBe('LENT')
  })

  test('a return above what is owed puts the rest in interest; with nothing owed it is not assumed to be interest', () => {
    const s = state([leg('LENT', 5000)])
    expect(prefillSplit(s, 'RETURNED', 5200)).toEqual({ principal: 5000, extra: 200 })
    expect(prefillSplit(s, 'RETURNED', 3000)).toEqual({ principal: 3000, extra: 0 })
    expect(prefillSplit(EMPTY_SUMMARY, 'RETURNED', 700)).toEqual({ principal: 700, extra: 0 })
    expect(prefillSplit(EMPTY_SUMMARY, 'BORROWED', 700)).toEqual({ principal: 700, extra: 0 })
  })

  test('the two boxes can never use more than is available', () => {
    expect(checkSplit('900', '100', 1000)).toMatchObject({ ok: true, principal: 900, extra: 100, total: 1000 })
    expect(checkSplit('900', '101', 1000).ok).toBe(false)
    expect(checkSplit('', '', 1000).ok).toBe(false)
    expect(checkSplit('abc', '', 1000).ok).toBe(false)
    expect(checkSplit('-5', '10', 1000).ok).toBe(false)
    expect(checkSplit('1,500', '', null)).toMatchObject({ ok: true, principal: 1500 })
    expect(restText(400, 1000)).toContain(formatMoney(600))
    expect(restText(1000, 1000)).toBe('')
  })

  test('hand borrowing without an account is warned about', () => {
    expect(needsNoAccountWarning('BORROWED', null)).toBe(true)
    expect(needsNoAccountWarning('BORROWED', 'a1')).toBe(false)
    expect(needsNoAccountWarning('RETURNED', null)).toBe(false)
    expect(hasUnplacedBorrowing(state([leg('BORROWED', 100)]))).toBe(true)
    expect(hasUnplacedBorrowing(state([leg('BORROWED', 100, 0, { mirror_id: 'm' })]))).toBe(false)
    expect(hasUnplacedBorrowing(state([leg('BORROWED', 100), leg('LENT', 100)]))).toBe(false)
  })

  test('a card lender needs an answer about the card dues', () => {
    expect(recordFormError({ title: ' ' })).toBeTruthy()
    expect(recordFormError({ title: 'A', cardId: 'c1', inDues: null })).toBeTruthy()
    expect(recordFormError({ title: 'A', cardId: 'c1', inDues: false })).toBeNull()
    expect(recordFormError({ title: 'A', cardId: null, inDues: null })).toBeNull()
  })
})

describe('record wording', () => {
  test('next step follows the state', () => {
    expect(nextStep(state([]))).toContain('add the money')
    expect(nextStep(state([leg('BORROWED', 100)]))).toContain('pass it on')
    expect(nextStep(state([leg('BORROWED', 100), leg('LENT', 100)]))).toContain('mark it returned')
    expect(nextStep(state([leg('BORROWED', 100), leg('LENT', 100), leg('REPAID', 100)]))).toBe('Has the money come back?')
    expect(nextStep(state([leg('BORROWED', 100), leg('RETURNED', 100), leg('LENT', 100)]))).toContain('mark it repaid')
    expect(nextStep(state([leg('LENT', 100), leg('RETURNED', 120)]))).toContain('more came back')
    expect(nextStep(state([leg('LENT', 100), leg('RETURNED', 100)]))).toContain('Closed')
    expect(nextStep(state([leg('LENT', 100), leg('RETURNED', 100)], { reopened: true }))).toContain('close it')
    expect(nextStep(state([leg('LENT', 100, 0, { active: false, problem: 'deleted' })]))).toContain('no longer counted')
    expect(suggestionRoles(state([leg('BORROWED', 100)]))).toEqual(['LENT', 'REPAID'])
    expect(suggestionRoles(state([leg('LENT', 100), leg('RETURNED', 100)]))).toEqual([])
  })

  test('interest is explained as the difference', () => {
    expect(netLines(state([leg('LENT', 100)]))).toHaveLength(1)
    const gain = state([leg('LENT', 100), leg('RETURNED', 100, 30), leg('REPAID', 0, 10)])
    expect(netLines(gain).join(' ')).toContain(`${formatMoney(20)}, counts as income`)
    const loss = state([leg('BORROWED', 100), leg('REPAID', 100, 15)])
    expect(netLines(loss).join(' ')).toContain('counts as spending.')
    expect(netLines(state([leg('LENT', 100), leg('RETURNED', 50, 5)])).join(' ')).toContain('While a record is open')
  })

  test('closed records are kept apart, and inactive entries show their problem', () => {
    const open = state([leg('LENT', 100)])
    const closed = state([leg('LENT', 100), leg('RETURNED', 100)])
    expect(splitRecords([closed, open])).toEqual({ open: [open], closed: [closed] })
    const view = legView(leg('LENT', 100, 0, { active: false, problem: 'too_big', is_hand: false, txId: 't1' }), new Map([['t1', { merchant: 'Ravi Stores' }]]))
    expect(view.problem).toMatch(/^Not counted\./)
    expect(view.detail).toContain('Ravi Stores')
    expect(view.canEdit).toBe(true)
    expect(legView(leg('LENT', 100, 0, { is_hand: false, txId: null, problem: 'missing' }), new Map()).canEdit).toBe(false)
    expect(failText('too_big')).toContain('more than is left')
    expect(failText('direction')).toContain('cannot be used')
  })

  test('Today lines appear only within 7 days, overdue ones too', () => {
    const s = state([leg('BORROWED', 100), leg('LENT', 100)], { return_date: day(12), repay_date: day(25) })
    const lines = dueLines(dueSoon([s], day(10)))
    expect(lines).toHaveLength(1)
    expect(lines[0].text).toBe(`${formatMoney(100)} due back in 2 days`)
    expect(dueLines(dueSoon([s], day(1)))).toHaveLength(0)
    expect(dueLines(dueSoon([s], day(13)))[0]).toMatchObject({ overdue: true, text: `${formatMoney(100)} was due back yesterday` })
  })

  test('held money is described by what is really taken off', () => {
    expect(heldNote({ heldForLender: 0, heldDeducted: 0 })).toBeNull()
    expect(heldNote({ heldForLender: 100, heldDeducted: 100 })).toContain('taken off this total')
    expect(heldNote({ heldForLender: 100, heldDeducted: 0 })).toContain('already inside your card dues')
    expect(heldNote({ heldForLender: 100, heldDeducted: 40 })).toContain(formatMoney(40))
  })

  test('payments and app-made rows find their record', () => {
    const s = state([leg('LENT', 100, 0, { txId: 't1', transaction_id: 't1', is_hand: false }), leg('RETURNED', 10, 0, { mirror_id: 'm1' })])
    expect(recordIdsFor({ id: 't1', source: 'SMS' }, [s])).toEqual(['r1'])
    expect(recordIdsFor({ id: 'm1', source: 'PASS_HAND' }, [s])).toEqual(['r1'])
    expect(recordIdsFor({ id: 'x', source: 'PASS', external_id: 'pass_off_r1' }, [s])).toEqual(['r1'])
    expect(recordIdsFor({ id: 't2', source: 'SMS' }, [s])).toEqual([])
  })

  test('deleting or splitting a linked payment says what happens', () => {
    expect(deletedMessage({ amount: 100, pass_amount: 100 })).toContain('no longer counts')
    expect(deletedMessage({ amount: 100 })).toBe('Transaction deleted')
    expect(splitRefusedText({ amount: 100, pass_amount: 60 })).toContain(formatMoney(60))
  })
})
