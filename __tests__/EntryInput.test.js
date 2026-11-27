import {
  pressKey, amountToInput, inputToAmount, displayAmount, entryTimestamp, buildEntry, canPreview, previewLine, quickCategories,
} from '../src/services/EntryInput'
import { setRegion, formatMoney } from '../src/regions'
import { saveNewEntry } from '../src/data/entries'
import { createTransaction } from '../src/data/transactions'
import { recordCashPayment, recordCashWithdrawal } from '../src/data/cash'

jest.mock('../src/data/transactions', () => ({ createTransaction: jest.fn() }))
jest.mock('../src/data/cash', () => ({ recordCashPayment: jest.fn(), recordCashWithdrawal: jest.fn() }))
jest.mock('../src/data/kinds', () => ({ setPayeeUsual: jest.fn() }))

const DOT = { decimal: '.', decimals: 2 }
const COMMA = { decimal: ',', decimals: 2 }
const WHOLE = { decimal: '.', decimals: 0 }
const type = (keys, format) => keys.reduce((input, key) => pressKey(input, key, format), '')

const NOW = new Date(2026, 10, 26, 10, 30).getTime()
const draft = (patch = {}) => ({
  mode: 'payment', direction: 'DEBIT', amount: '250', merchant: '', category: null, date: '2026-11-26',
  notes: '', tags: '', accountId: null, cardId: null, cash: false, ...patch,
})
const build = (patch, initial = {}, format = DOT) => buildEntry(draft(patch), initial, { now: NOW, ...format })

beforeEach(() => setRegion('IN'))

describe('keypad', () => {
  test('types digits, replacing a lone zero', () => {
    expect(type(['0', '0', '5', '0'], DOT)).toBe('50')
  })

  test('allows one decimal mark and only the currency decimals', () => {
    expect(type(['1', 'decimal', 'decimal', '2', '3', '4'], DOT)).toBe('1.23')
    expect(type(['decimal', '5'], COMMA)).toBe('0,5')
    expect(type(['1', '2', 'decimal', '5'], WHOLE)).toBe('125')
  })

  test('deletes, clears, limits length and ignores other keys', () => {
    expect(pressKey('12,', 'back', COMMA)).toBe('12')
    expect(pressKey('12', 'clear', COMMA)).toBe('')
    expect(type(Array(14).fill('9'), DOT)).toHaveLength(10)
    expect(pressKey('1', '-', DOT)).toBe('1')
  })

  test('reads the amount with either decimal mark', () => {
    expect(inputToAmount('12,50', ',')).toBe(12.5)
    expect(inputToAmount('12.', '.')).toBe(12)
    expect(inputToAmount('', '.')).toBeNull()
    expect(inputToAmount('0,00', ',')).toBeNull()
  })

  test('turns a stored number into typed text without changing its size', () => {
    expect(amountToInput(12.5, COMMA)).toBe('12,50')
    expect(inputToAmount(amountToInput(12.5, COMMA), ',')).toBe(12.5)
    expect(amountToInput(250, DOT)).toBe('250')
    expect(amountToInput(1000, WHOLE)).toBe('1000')
    expect(amountToInput(null, DOT)).toBe('')
    expect(amountToInput(undefined, DOT)).toBe('')
  })

  test('shows grouped money and keeps a half-typed fraction', () => {
    expect(displayAmount('1234', { decimal: '.' })).toBe(formatMoney(1234))
    expect(displayAmount('1234.0', { decimal: '.' })).toBe(`${formatMoney(1234)}.0`)
    expect(displayAmount('', { decimal: '.' })).toBe(formatMoney(0))
  })
})

describe('entry date', () => {
  test('rejects future and impossible dates', () => {
    expect(entryTimestamp('2026-11-27', { now: NOW }).error).toMatch(/future/)
    expect(entryTimestamp('2026-02-30', { now: NOW }).error).toMatch(/real date/)
  })

  test('keeps the exact saved time when the date is untouched', () => {
    const original = new Date(2026, 10, 20, 23, 15, 42).getTime()
    expect(entryTimestamp('2026-11-20', { original, now: NOW }).timestamp).toBe(original)
  })

  test('never lands later than now when a late-evening payment is moved to today', () => {
    const original = new Date(2026, 10, 20, 23, 15).getTime()
    expect(entryTimestamp('2026-11-26', { original, now: NOW }).timestamp).toBe(NOW)
  })
})

describe('buildEntry', () => {
  test('validates the amount and date', () => {
    expect(build({ amount: '' }).error).toMatch(/greater than 0/)
    expect(build({ date: '2026-12-01' }).error).toMatch(/future/)
  })

  test('keeps every field', () => {
    const { values } = build({ merchant: ' Cafe ', category: 'Food & Dining', notes: ' tea ', tags: '#Trip, work', accountId: 'a1' })
    expect(values).toEqual({
      amount: 250, merchant: 'Cafe', type: 'DEBIT', category: 'Food & Dining', timestamp: NOW,
      notes: 'tea', tags: 'trip,work', account_id: 'a1', card_id: null,
    })
  })

  test('flags cash and cash withdrawals for the cash pocket', () => {
    expect(build({ cash: true }).values.cash).toBe(true)
    expect(build({ mode: 'withdrawal', accountId: 'a1' }).values)
      .toEqual({ withdrawal: true, amount: 250, timestamp: NOW, account_id: 'a1', card_id: null })
  })

  test('does not turn an edited refund or card payment into something else', () => {
    const refund = { id: 't', type: 'REFUND', card_id: 'c1', amount: 250, timestamp: NOW }
    expect(build({ direction: 'CREDIT', cardId: 'c1' }, refund).values).toMatchObject({ type: 'REFUND', card_id: 'c1' })
    const payment = { ...refund, type: 'CREDIT' }
    expect(build({ direction: 'CREDIT', cardId: 'c1' }, payment).values).toMatchObject({ type: 'CREDIT', card_id: 'c1' })
    expect(build({ direction: 'CREDIT', cardId: 'c1' }).values.card_id).toBeNull()
  })

  test('leaves an untouched stored amount exactly as it was', () => {
    const initial = { id: 't', amount: 100.4, timestamp: NOW }
    expect(build({ amount: amountToInput(100.4, WHOLE) }, initial, WHOLE).values.amount).toBe(100.4)
  })
})

describe('still safe today', () => {
  const base = { initial: {}, mode: 'payment', direction: 'DEBIT', date: '2026-11-26', now: NOW }

  test('is only for a new home-currency payment dated today', () => {
    expect(canPreview(base)).toBe(true)
    expect(canPreview({ ...base, direction: 'CREDIT' })).toBe(false)
    expect(canPreview({ ...base, date: '2026-11-25' })).toBe(false)
    expect(canPreview({ ...base, initial: { id: 't' } })).toBe(false)
    expect(canPreview({ ...base, initial: { currency: 'USD' } })).toBe(false)
    expect(canPreview({ ...base, mode: 'withdrawal' })).toBe(false)
  })

  test('words the preview, and says nothing when it is unavailable', () => {
    const result = { period: { mode: 'MONTH' } }
    expect(previewLine(result, null, 10)).toBeNull()
    expect(previewLine(result, { safeToday: 390, overToday: 0, shortfall: 0, left: 900 }, 250))
      .toEqual({ tone: 'good', text: `${formatMoney(390)} would still be safe today` })
    expect(previewLine(result, { safeToday: 0, overToday: 20, shortfall: 0, left: 900 }, 250).tone).toBe('alert')
    expect(previewLine(result, { safeToday: 0, overToday: 20, shortfall: 5, left: -5 }, 250).text).toMatch(/more than is left/)
  })
})

describe('quick categories', () => {
  test('always offers four and keeps the chosen one visible', () => {
    const tx = { type: 'DEBIT', merchant: '' }
    expect(new Set(quickCategories(tx, [], NOW)).size).toBe(4)
    expect(quickCategories(tx, [], NOW, 'Healthcare')).toContain('Healthcare')
  })
})

describe('saveNewEntry', () => {
  beforeEach(() => jest.clearAllMocks())
  const values = { amount: 5, type: 'DEBIT', timestamp: NOW, account_id: 'a1', card_id: null }

  test('saves an ordinary entry with its source', () => {
    saveNewEntry(values, { source: 'VOICE', raw_text: 'spent 5' })
    expect(createTransaction).toHaveBeenCalledWith({ ...values, source: 'VOICE', raw_text: 'spent 5' })
  })

  test('sends cash and withdrawals to the cash pocket calls', () => {
    saveNewEntry({ ...values, cash: true }, { source: 'MANUAL' })
    expect(recordCashPayment).toHaveBeenCalledWith({ ...values, source: 'MANUAL' })
    saveNewEntry({ ...values, withdrawal: true })
    expect(recordCashWithdrawal).toHaveBeenCalledWith({ amount: 5, fromAccountId: 'a1', cardId: null, timestamp: NOW })
    expect(createTransaction).not.toHaveBeenCalled()
  })
})
