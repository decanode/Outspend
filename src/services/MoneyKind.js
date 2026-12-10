// Money kinds (DESIGN.md N11): what a movement is, apart from its category. effectiveKind() is the
// one place that decides it; every total goes through it.
import { isCardPaymentText, isCardReceiptNotice, isCardBillReceiptText } from './TransferDetector'
import { isIncomeValue } from '../constants/categories'

/**
 * N10 money passing through. A payment's `pass_amount` (kept by data/pass.syncPass) is the part of it
 * held by passing-through records; it counts in no total. Rows the app makes for N10 carry a source:
 * PASS = the netted interest or a write-off (counts, moves no balance), PASS_HAND = the account
 * movement of a hand-entered leg (moves a balance, counts nowhere).
 */
export const PASS_SOURCE = Object.freeze({ NET: 'PASS', HAND: 'PASS_HAND' })
export const isPassRow = (t) => t.source === PASS_SOURCE.NET || t.source === PASS_SOURCE.HAND

export const roundMoney = (n) => Math.round(n * 1000) / 1000 + 0 // + 0 turns -0 into 0

/** Your own part of a payment: your share of a split, else the full amount. */
export const ownAmount = (t) => (t.my_share !== null && t.my_share !== undefined && t.my_share >= 0 ? t.my_share : t.amount)

export const passedOf = (t) => (t.pass_amount > 0 ? Math.min(t.pass_amount, ownAmount(t)) : 0)

/** What is left of your part after the passing-through amount: the only figure totals may use. */
export const countedAmount = (t) => (passedOf(t) ? roundMoney(ownAmount(t) - passedOf(t)) : ownAmount(t))

/**
 * For pattern detectors that read `amount`: the row with the passing part taken out. Takes plain
 * objects only. A row with nothing passing through is returned as it is.
 */
export const withoutPassed = (t) => {
  const passed = passedOf(t)
  if (!passed) return t
  const shared = t.my_share !== null && t.my_share !== undefined
  return { ...t, amount: roundMoney(t.amount - passed), my_share: shared ? countedAmount(t) : t.my_share, pass_amount: null }
}

/** Recurring-payment and unusual-spend logic ignores N10 rows and any payment that is partly passing through. */
export const isOrdinaryPayment = (t) => !isPassRow(t) && !passedOf(t)

/** Kind ids, fixed by DESIGN.md N11. PASS is not stored as a kind: N10 works through pass_amount. */
export const KIND = Object.freeze({
  SPEND: 'SPEND', INCOME: 'INCOME', INVEST: 'INVEST', TRANSFER: 'TRANSFER', CASH: 'CASH',
  LOAN: 'LOAN', PASS: 'PASS', REFUND: 'REFUND',
  LOAN_IN: 'LOAN_IN', // N19: money the user borrowed. Neither income nor spending; balances still move
})

const { SPEND, INCOME, INVEST, TRANSFER, CASH, LOAN, REFUND, LOAN_IN } = KIND

const BY_TYPE = {
  DEBIT: [SPEND, LOAN, INVEST, TRANSFER, CASH],
  CREDIT: [INCOME, LOAN_IN, REFUND, INVEST, TRANSFER],
  REFUND: [REFUND, INCOME, INVEST, TRANSFER],
}

/** Kinds a payee can be given as its usual one. CASH needs a cash account, so it is per payment. */
export const RULE_KINDS = [SPEND, INCOME, INVEST, TRANSFER, LOAN]

const isCardBillPayment = (t) => t.type === 'DEBIT' && isCardPaymentText(t.raw_text)

/**
 * The kinds this row can have. A card bill payment can never be a loan payment: the purchases it
 * pays for are already in spending.
 */
export const kindsFor = (t) => {
  const kinds = BY_TYPE[t.type] || []
  if (isCardBillPayment(t)) return kinds.filter(k => k !== LOAN)
  // Money posted to a card, or returned into the cash pocket, is never a loan received.
  return t.card_id || t.to_account_id ? kinds.filter(k => k !== LOAN_IN) : kinds
}

/**
 * The kinds the user may be offered for a stored payment. An app-made N10 row has none; a payment
 * with a part passing through cannot become a cash move, which would break its link.
 */
export const choosableKinds = (t) => {
  if (isPassRow(t)) return []
  const kinds = kindsFor(t)
  // A borrowing held by a passing-through record (N10) cannot also be the user's own loan (N19).
  return t.pass_amount > 0 ? kinds.filter(k => k !== CASH && k !== LOAN_IN) : kinds
}

const flagged = (t) =>t.transfer === 'AUTO' || t.transfer === 'USER'

/**
 * The kind a row counts as. A stored kind (the user's, or a payee rule's) wins when it fits the
 * row; otherwise the old rules decide. `linked` is the payment a refund reverses, when known: money
 * returned from an investment payment is not a spending refund.
 */
export const effectiveKind = (t, linked = null) => {
  if (t.kind && kindsFor(t).includes(t.kind)) return t.kind
  if (flagged(t)) return t.to_account_id ? CASH : TRANSFER
  // Money arriving on a saved card is never earned, however the bank words it; and a bill payment
  // saved before its wording was recognised is still one. 'NOT' is the user saying otherwise.
  if (!t.transfer && ((t.type === 'CREDIT' && t.card_id) || (t.type !== 'REFUND' && isCardReceiptNotice(t.raw_text)))) return TRANSFER
  if (t.type === 'CREDIT') return INCOME
  if (t.type === 'REFUND') return linked && linked.kind === INVEST ? INVEST : REFUND
  return SPEND
}

/** The card's side of a bill payment: your own money arriving on your card, never money received. */
export const isCardBillReceipt = (t) =>
  t.type !== 'REFUND' && effectiveKind(t) === TRANSFER &&
  (isCardBillReceiptText(t.raw_text) || (t.type === 'CREDIT' && !!t.card_id))

/** Moves between your own places (own accounts, card bill, cash withdrawal): neither spent nor earned. */
export const isTransfer = (t) => {
  const kind = effectiveKind(t)
  return kind === TRANSFER || kind === CASH
}

export const isSpendingKind = (kind) => kind === SPEND || kind === LOAN || kind === REFUND

/** True when the row takes income categories (N15): only what counts as income. */
export const takesIncomeCategory = (row) => effectiveKind(row) === INCOME

/** An income category only on income, a spending category never on income. No category always fits. */
export const categoryAllowed = (row, category) => !category || isIncomeValue(category) === takesIncomeCategory(row)

/**
 * Investment money coming back (N15): the part of it the user said is gain, which counts as income
 * (category Profit). The rest is their own money returning. Only incoming money stored as an
 * investment has one. statedGain is what N10 may not link; gainOf is what counts, never more than
 * is left after any passing-through part.
 */
export const statedGain = (t) =>
  (t.kind === INVEST && t.type !== 'DEBIT' && t.gain_amount > 0 ? Math.min(t.gain_amount, ownAmount(t)) : 0)

export const gainOf = (t) => (statedGain(t) ? Math.max(0, Math.min(statedGain(t), countedAmount(t))) : 0)

/** Whether this payment can have a profit part at all: money coming in that can be an investment. */
export const canHaveGain = (t) => t.type !== 'DEBIT' && !t.currency && !t.card_id && choosableKinds(t).includes(INVEST)

/** Why `gain` cannot be the profit part of `t`, or null. */
export const gainProblem = (t, gain) => {
  if (t.type === 'DEBIT' || !choosableKinds(t).includes(INVEST)) return 'not_allowed'
  if (!Number.isFinite(gain) || gain < 0) return 'amount'
  if (!gain) return null
  if (t.currency) return 'foreign' // outside the home totals anyway
  if (t.card_id) return 'not_allowed' // a credit on a card is never income
  if (gain > ownAmount(t)) return 'too_big'
  return gain > countedAmount(t) + 0.0005 ? 'passing' : null
}

/** True when the row adds to, or takes from, spending. */
export const countsAsSpending = (t, linked = null) => isSpendingKind(effectiveKind(t, linked))

/**
 * The kind a payee rule may put on a row, or null. The user's own choice about the row wins (a
 * chosen kind, or the transfer switch), cash moves keep the cash rules, and a card bill payment is
 * never turned back into spending.
 */
export const ruleKindFor = (kind, row) => {
  if (!kind || isPassRow(row) || !RULE_KINDS.includes(kind) || !kindsFor(row).includes(kind)) return null
  if (row.kind_source === 'USER' || row.transfer === 'USER' || row.transfer === 'NOT' || row.to_account_id) return null
  if (kind === SPEND && isCardBillPayment(row)) return null
  return kind
}
