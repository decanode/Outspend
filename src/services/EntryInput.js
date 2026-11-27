// Quick add (DESIGN.md 5.7): keypad input, form values and the "still safe today" wording. Pure.
import { formatMoney, homeCurrency, getRegion, currencyInfo, isForeignCurrency } from '../regions'
import { parseDateInput, toDateInput } from '../utils/format'
import { tagsToString } from './Planning'
import { likelyCategories } from './SortQueue'
import { periodNoun } from './TodayText'
import { UNKNOWN_VENDOR } from './RuleEngine'
import { pickerCategories, subOf, isIncomeValue } from '../constants/categories'
import { kindsFor, categoryAllowed, takesIncomeCategory } from './MoneyKind'

const MAX_WHOLE_DIGITS = 10

// The keypad text is the amount as typed: digits plus the region's decimal mark, never grouped.

/** key: '0'-'9', 'decimal', 'back' or 'clear'. A key that does not fit leaves the input as it is. */
export const pressKey = (input, key, { decimal, decimals }) => {
  if (key === 'clear') return ''
  if (key === 'back') return input.slice(0, -1)
  const at = input.indexOf(decimal)
  if (key === 'decimal') {
    if (decimals === 0 || at >= 0) return input
    return `${input || '0'}${decimal}`
  }
  if (!/^\d$/.test(key)) return input
  if (at >= 0) return input.length - at - 1 < decimals ? input + key : input
  if (input === '0') return key
  return input.length < MAX_WHOLE_DIGITS ? input + key : input
}

/**
 * A stored number as typed text. Use this (never String(number)) to fill an amount field:
 * where the decimal mark is a comma, "12.5" would be read back as 125.
 */
export const amountToInput = (amount, { decimal, decimals }) => {
  if (!(amount > 0)) return ''
  const fixed = amount.toFixed(decimals)
  if (!(Number(fixed) > 0)) return ''
  if (Number(fixed) === Math.trunc(Number(fixed))) return String(Math.trunc(Number(fixed)))
  return fixed.replace('.', decimal)
}

/** Prefills a typed amount field of a form with a saved home-currency number; zero and negatives stay. */
export const fieldAmount = (value) => {
  if (!Number.isFinite(value)) return ''
  // Never fewer than 2 places: that is what parseAmount keeps, so saving unchanged loses nothing.
  const format = { decimal: getRegion().decimal, decimals: Math.max(2, currencyInfo(homeCurrency()).decimals) }
  const text = amountToInput(Math.abs(value), format)
  if (!text) return '0'
  return value < 0 ? `-${text}` : text
}

/** Quick add pre-filled from a skipped message, in the currency the message named. */
export const skippedInitial = (entry) =>
  ({ amount: entry.amount, type: 'DEBIT', timestamp: entry.timestamp, currency: foreignCode(entry) })

/** The row to save for it. A foreign amount keeps its currency, so it stays out of home totals. */
export const skippedFields = (entry, values) =>
  ({ ...values, source: 'MANUAL', raw_text: entry.body, external_id: entry.id, currency: foreignCode(entry) })

const foreignCode = (entry) => (isForeignCurrency(entry) ? entry.currency : null)

/** The number typed on the keypad, or null when it is not above zero. */
export const inputToAmount = (input, decimal) => {
  const n = Number(String(input).replace(decimal, '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Keypad text as money, grouped for the region, keeping a half-typed fraction. */
export const displayAmount = (input, { decimal, code = null }) => {
  const [whole, fraction] = input.split(decimal)
  const money = formatMoney(Number(whole || 0), code)
  return fraction === undefined ? money : `${money}${decimal}${fraction}`
}

/** The moment to save for a chosen day: { timestamp } or { error }. A changed date is never later than now. */
export const entryTimestamp = (date, { original = null, now }) => {
  const parsed = parseDateInput(date, original || now)
  if (!parsed) return { error: 'Date must be a real date like 2026-10-31.' }
  if (date.trim() > toDateInput(now)) return { error: 'Date cannot be in the future.' }
  // An untouched date keeps the exact saved time.
  if (original && date === toDateInput(original)) return { timestamp: original }
  return { timestamp: Math.min(parsed, now) }
}

/**
 * Validate the form. draft: { mode: 'payment' | 'withdrawal', direction: 'DEBIT' | 'CREDIT', amount (keypad text),
 * merchant, category, sub, kind, rememberKind, date, notes, tags, accountId, cardId, cash }. Returns { values } or { error }.
 * `cash` and `withdrawal` in values are routing flags for data/entries.saveNewEntry.
 */
export const buildEntry = (draft, initial, { now, decimal, decimals }) => {
  const untouched = initial.amount > 0 && draft.amount === amountToInput(initial.amount, { decimal, decimals })
  const amount = untouched ? initial.amount : inputToAmount(draft.amount, decimal)
  if (!amount) return { error: 'Enter an amount greater than 0.' }
  const when = entryTimestamp(draft.date, { original: initial.timestamp, now })
  if (when.error) return { error: when.error }
  if (draft.mode === 'withdrawal') {
    return { values: { withdrawal: true, amount, timestamp: when.timestamp, account_id: draft.accountId, card_id: draft.cardId } }
  }
  // A refund stays a refund while it is still marked as money received.
  let type = 'DEBIT'
  if (draft.direction === 'CREDIT') type = initial.type === 'REFUND' ? 'REFUND' : 'CREDIT'
  // An income category is saved only on income, and the reverse. What a stored payment already had
  // stays while the form leaves it and the direction alone, so editing never drops an old value.
  const kept = initial.id && type === initial.type && draft.category === initial.category && !draft.kind
  const row = { type, raw_text: initial.raw_text, transfer: initial.transfer, kind: draft.kind || initial.kind }
  const category = kept || categoryAllowed(row, draft.category) ? draft.category : null
  const values = {
    amount,
    merchant: draft.merchant.trim() || UNKNOWN_VENDOR,
    type,
    category,
    timestamp: when.timestamp,
    notes: draft.notes.trim() || null,
    tags: tagsToString(draft.tags) || null,
    account_id: draft.accountId,
    // Card payments and refunds already on a card keep it: card dues depend on it.
    card_id: type === 'DEBIT' || type === initial.type ? draft.cardId : null,
  }
  const sub = subOf(category, draft.sub)
  if (sub || initial.category_sub) values.category_sub = sub
  if (draft.kind && kindsFor({ type, raw_text: initial.raw_text }).includes(draft.kind)) {
    values.kind = draft.kind
    if (draft.rememberKind) values.rememberKind = true
  }
  if (draft.cash) values.cash = true
  return { values }
}

/** Only a new payment, spent today, in the home currency, changes "safe to spend today". */
export const canPreview = ({ initial, mode, direction, date, now }) =>
  !initial.id && mode === 'payment' && direction === 'DEBIT' && date === toDateInput(now) &&
  (!initial.currency || initial.currency === homeCurrency())

/** preview: previewSpend(result, amount). Returns { text, tone: 'good' | 'alert' } or null. */
export const previewLine = (result, preview, amount) => {
  if (!preview) return null
  const noun = periodNoun(result.period)
  if (preview.shortfall > 0) return { tone: 'alert', text: `${formatMoney(preview.shortfall)} more than is left for this ${noun}` }
  if (preview.overToday > 0) {
    return { tone: 'alert', text: `${formatMoney(preview.overToday)} over today's amount, ${formatMoney(preview.left)} left this ${noun}` }
  }
  const safe = formatMoney(preview.safeToday)
  return { tone: 'good', text: amount > 0 ? `${safe} would still be safe today` : `${safe} safe to spend today` }
}

/** The categories shown as one-tap choices. A chosen category outside them takes the last place. */
export const quickCategories = (tx, history, now, selected = null, n = 4) => {
  const likely = likelyCategories(tx, history, now, n)
  const income = takesIncomeCategory(tx)
  const picks = [...new Set([...likely, ...pickerCategories(income).map(c => c.value)])].slice(0, n)
  return !selected || picks.includes(selected) || isIncomeValue(selected) !== income ? picks : [...picks.slice(0, -1), selected]
}
