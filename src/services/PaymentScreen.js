// The one payment screen (DESIGN.md N14): which rows apply, their wording, and what a small editor saves. Pure.
import { buildEntry, amountToInput } from './EntryInput'
import { KIND, effectiveKind, isTransfer, isCardBillReceipt, roundMoney } from './MoneyKind'
import { isCashMove } from './CashPocket'
import { UNKNOWN_VENDOR } from './RuleEngine'
import { formatMoney } from './Analytics'
import { toDateInput, SOURCE_LABELS } from '../utils/format'

const TYPE_LABELS = { DEBIT: 'Spent', CREDIT: 'Received', REFUND: 'Refund' }

/** The columns each editor may change. Nothing else of the payment is ever written by it. */
const FIELDS = {
  amount: ['amount', 'type', 'category', 'category_sub', 'card_id'],
  name: ['merchant'],
  date: ['timestamp'],
  source: ['account_id', 'card_id'],
  note: ['notes', 'tags'],
}

/** The stored payment as the entry form would hold it. */
export const draftFrom = (tx, format) => ({
  mode: 'payment',
  direction: tx.type === 'DEBIT' ? 'DEBIT' : 'CREDIT',
  amount: amountToInput(tx.amount, format),
  merchant: tx.merchant && tx.merchant !== UNKNOWN_VENDOR ? tx.merchant : '',
  category: tx.category || null,
  sub: tx.category_sub || null,
  kind: null,
  rememberKind: false,
  date: toDateInput(tx.timestamp),
  notes: tx.notes || '',
  tags: tx.tags || '',
  accountId: tx.account_id || null,
  cardId: tx.card_id || null,
  cash: false,
})

/**
 * What one editor saves, checked by the same rules as the entry form (EntryInput.buildEntry).
 * tx: a plain stored payment. changes: the draft fields the editor holds. format: { now, decimal, decimals }.
 * Returns { patch } with only the columns that differ, or { error }. A saved edit counts as reviewed.
 */
export const editPatch = (tx, field, changes, { now, decimal, decimals }) => {
  const draft = { ...draftFrom(tx, { decimal, decimals }), ...changes }
  // Only the date editor judges the date, so an odd stored time cannot block other edits.
  const latest = field === 'date' ? now : Math.max(now, tx.timestamp || 0)
  const { values, error } = buildEntry(draft, tx, { now: latest, decimal, decimals })
  if (error) return { error }
  const patch = {}
  for (const key of FIELDS[field]) {
    if (values[key] !== undefined && (values[key] ?? null) !== (tx[key] ?? null)) patch[key] = values[key]
  }
  if (field === 'source' && ('account_id' in patch || 'card_id' in patch)) patch.link_source = 'USER'
  if (tx.needs_review) patch.needs_review = false
  return { patch }
}

export const hasShare = (tx) => tx.my_share !== null && tx.my_share !== undefined

/**
 * A new amount for a payment that may be split: others' parts stay, your share takes the change.
 * Returns { ok, share } (share undefined when not split) or { ok: false, others } when their parts
 * are more than the new amount.
 */
export const amountAgainstSplit = (tx, splits, amount) => {
  if (!hasShare(tx) && !splits.length) return { ok: true }
  const others = roundMoney(splits.length ? splits.reduce((s, x) => s + x.amount, 0) : Math.max(0, tx.amount - tx.my_share))
  if (others > amount + 0.001) return { ok: false, others }
  return { ok: true, share: Math.max(0, roundMoney(amount - others)) }
}

export const editErrorText = (result, currency = null) => ({
  parts: `Other people's parts add up to ${formatMoney(result.others || 0, currency)}, more than this amount. Change or remove the split first.`,
  split: 'This payment is split with other people, so it cannot become money received. Remove the split first.',
  pass_row: 'This entry belongs to a passing-through record and cannot be changed here.',
}[result.reason] || 'Could not save. Please try again.')

/** Which rows apply to this payment. linked: the payment a refund reverses, when known. */
export const rowsFor = (tx, linked = null) => {
  const kind = effectiveKind(tx, linked)
  // A loan received has no category either: it is not spending or income.
  const moving = kind === KIND.TRANSFER || kind === KIND.CASH || kind === KIND.LOAN_IN
  return {
    category: !moving,
    // An existing split stays reachable, so it can be changed or removed.
    split: hasShare(tx) || (tx.type === 'DEBIT' && !moving && !isCashMove(tx)),
  }
}

export const sourceLabel = (tx) => {
  if (isCashMove(tx)) return 'Taken from'
  if (isCardBillReceipt(tx)) return 'Card paid'
  return tx.type === 'DEBIT' ? 'Paid from' : 'Received in'
}

/** The saved account or card by name, else the digits from the message, else null. */
export const sourceValue = (tx, accounts, cards) => {
  const found = cards.find(c => c.id === tx.card_id) || accounts.find(a => a.id === tx.account_id)
  const digits = tx.last4 ? `••${tx.last4}` : null
  if (!found) return digits
  return digits ? `${found.name} ${digits}` : found.name
}

/** The two lines under the amount: how it was paid, then where the entry came from. */
export const howPaid = (tx) => {
  const mode = tx.payment_mode
  const type = isCardBillReceipt(tx) ? 'Card bill paid' : TYPE_LABELS[tx.type] || tx.type
  const first = mode ? `${type}, payment mode: ${mode}` : type
  const source = SOURCE_LABELS[tx.source] || tx.source
  return [first, [source ? `Source: ${source}` : null, tx.last4 ? `account or card ••${tx.last4}` : null].filter(Boolean).join(', ')]
}

export const transferNote = (tx) => {
  if (isCashMove(tx)) return 'Cash moved to your pocket. Not counted as spending.'
  if (!isTransfer(tx)) return null
  if (isCardBillReceipt(tx)) return 'Card bill paid. Card purchases count as spending when you make them, so this is not counted again. Add any missing purchases.'
  let why = 'detected'
  if (tx.kind_source === 'RULE') why = 'saved for this payee'
  else if (tx.kind_source === 'USER' || tx.transfer === 'USER') why = 'you marked it'
  return `Transfer (${why}). Not counted as spending.`
}

/** What a passing-through record still waits for. */
export const owedText = ({ personOwes = 0, youOwe = 0 }) => {
  const parts = []
  if (personOwes > 0) parts.push(`Still owed to you: ${formatMoney(personOwes)}`)
  if (youOwe > 0) parts.push(`You still owe: ${formatMoney(youOwe)}`)
  return parts.length ? parts.join('. ') : 'Nothing is still owed'
}
