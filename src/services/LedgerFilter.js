import { UNCATEGORIZED, PROFIT_CATEGORY, isIncomeValue, subOf } from '../constants/categories'
import { categoryWithSub } from './KindView'
import { isTransfer, shareOf } from './Analytics'
import { KIND, effectiveKind, isSpendingKind, passedOf, gainOf } from './MoneyKind'
import { isForeignCurrency } from '../regions'
import { parseTags } from './Planning'

export const UNASSIGNED = 'NONE' // account filter value: transactions not tied to any account or card

export const DEFAULT_FILTERS = {
  query: '',
  type: 'ALL', // ALL | DEBIT | CREDIT | REFUND
  from: 0, // period start (ms); the Period dropdown resolves its choice to this when picked
  category: null, // category name or UNCATEGORIZED
  account: null, // account/card id or UNASSIGNED
  tag: null,
  show: 'ALL', // ALL | NO_RECEIPT | TRANSFERS | HIDE_TRANSFERS
}

export const hasActiveFilters = (f) =>
  !!f.query || f.type !== 'ALL' || f.from > 0 || !!f.category || !!f.account || !!f.tag || f.show !== 'ALL'

/** True when a transaction belongs to the given account or card (or to none, for UNASSIGNED). */
export const matchesAccount = (t, account) =>
  account === UNASSIGNED ? !t.account_id && !t.card_id : t.account_id === account || t.card_id === account

/**
 * The Type filter. "Income" is what counts as income, not every incoming message: transfers, card
 * bill payments, loans received and credits on a card are left out.
 */
const matchesType = (t, type) => {
  if (type !== 'CREDIT') return t.type === type
  if (t.card_id) return false
  return (t.type === 'CREDIT' && effectiveKind(t) === KIND.INCOME) || gainOf(t) > 0
}

export const filterTransactions = (txs, f) => {
  const q = (f.query || '').trim().toLowerCase()
  return txs.filter(t => {
    if (t.timestamp < f.from) return false
    if (f.type !== 'ALL' && !matchesType(t, f.type)) return false
    // An investment return with a profit part is also found under Profit.
    if (f.category && (t.category || UNCATEGORIZED) !== f.category && !(f.category === PROFIT_CATEGORY && gainOf(t) > 0)) return false
    if (f.account && !matchesAccount(t, f.account)) return false
    if (f.tag && !parseTags(t.tags).includes(f.tag)) return false
    if (f.show === 'NO_RECEIPT' && (t.type !== 'DEBIT' || t.receipt_path)) return false
    if (f.show === 'TRANSFERS' && !isTransfer(t)) return false
    if (f.show === 'HIDE_TRANSFERS' && isTransfer(t)) return false
    // Search finds a category by its present name too (a renamed one keeps its stored value).
    // An income value is found by its label only, so "income" does not match every one of them.
    if (q && !`${t.merchant} ${(!isIncomeValue(t.category) && t.category) || ''}${t.category ? categoryWithSub(t.category, subOf(t.category, t.category_sub)) : ''} ${t.notes || ''} ${t.tags || ''} ${t.amount}`.toLowerCase().includes(q)) return false
    return true
  })
}

/** What a set of transactions adds up to as spending: only spending kinds, home currency only. */
export const spentIn = (txs) => {
  const byId = new Map(txs.map(t => [t.id, t]))
  return txs.reduce((sum, t) => (isForeignCurrency(t) ? sum : sum + signedSpend(t, byId.get(t.linked_transaction_id))), 0)
}

/** One row's part of a list total: your share of spending, minus money back, else nothing. */
export const signedSpend = (t, linked = null) => {
  const kind = effectiveKind(t, linked)
  if (!isSpendingKind(kind)) return 0
  return kind === KIND.REFUND ? -(t.amount - passedOf(t)) : shareOf(t)
}
