// Card dues (N9) and net worth. outstanding = opening due + all card spend - payments and credits.
import { accountBalance, isTransfer } from './Analytics'
import { isCardPaymentText, isCardReceiptNotice } from './TransferDetector'
import { isForeignCurrency } from '../regions'
import { heldDeduction } from './PassThrough'

/** The bank ("paid towards your card") and the card issuer ("payment received") may both report one payment. */
export const PAYMENT_NOTICE_WINDOW_MS = 3 * 86400000

const round = (n) => Math.round(n * 100) / 100

/** This card's movements, oldest first, each payment counted once. */
const movements = (card, txs) => {
  const items = txs
    .filter(t => t.card_id === card.id && !t.is_deleted && !isForeignCurrency(t))
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(t => {
      if (t.type === 'REFUND') return { t, at: t.timestamp, kind: 'credit' }
      if (t.type === 'CREDIT') return { t, at: t.timestamp, kind: 'payment' }
      if (isCardReceiptNotice(t.raw_text)) return { t, at: t.timestamp, kind: 'payment' }
      return isCardPaymentText(t.raw_text)
        ? { t, at: t.timestamp, kind: 'payment', notice: true }
        : { t, at: t.timestamp, kind: 'spend' }
    })
  const taken = new Set()
  for (const n of items.filter(i => i.notice)) {
    const twin = items.find(i => i.kind === 'payment' && !i.notice && !taken.has(i) && i.t.amount === n.t.amount &&
      Math.abs(i.t.timestamp - n.t.timestamp) <= PAYMENT_NOTICE_WINDOW_MS)
    if (!twin) continue
    taken.add(twin)
    // Counted once, dated at the first report, so a due the user typed in between already includes it.
    twin.at = Math.min(twin.at, n.at)
    n.kind = 'repeat'
  }
  return items.filter(i => i.kind !== 'repeat').sort((a, b) => a.at - b.at)
}

/**
 * What is owed on a card.
 * With an opening due (the user said what was owed at a time) the result counts from there and may
 * be negative (paid in advance). Without one it is `estimated`: built from captured messages only,
 * and a payment never takes it below zero, because it may pay for spending from before the history.
 */
export const cardDue = (card, txs) => {
  const hasOpening = card.opening_due !== null && card.opening_due !== undefined && !!card.opening_due_at
  const since = hasOpening ? card.opening_due_at : -Infinity
  let outstanding = hasOpening ? card.opening_due : 0
  const sums = { spend: 0, payment: 0, credit: 0 }
  for (const m of movements(card, txs)) {
    if (m.at <= since) continue
    sums[m.kind] += m.t.amount
    outstanding += m.kind === 'spend' ? m.t.amount : -m.t.amount
    if (!hasOpening) outstanding = Math.max(outstanding, 0)
  }
  return {
    outstanding: round(outstanding),
    openingDue: hasOpening ? card.opening_due : null,
    openingAt: hasOpening ? card.opening_due_at : null,
    spend: round(sums.spend),
    payments: round(sums.payment),
    credits: round(sums.credit),
    estimated: !hasOpening,
  }
}

/**
 * Cash withdrawals whose bank account is unknown while a tracked account could be the source. That
 * account was not reduced, so counting the cash as well would count the same money twice.
 */
const unmatchedWithdrawals = (accounts, txs) => {
  const pockets = new Map(accounts.filter(a => a.type === 'CASH').map(a => [a.id, a]))
  const banks = accounts.filter(a => a.type !== 'CASH' && !a.no_balance)
  return txs.filter(t => {
    if (t.is_deleted || t.account_id || t.card_id || t.type !== 'DEBIT' || !isTransfer(t) || isForeignCurrency(t)) return false
    const pocket = pockets.get(t.to_account_id)
    if (!pocket || t.timestamp <= pocket.last_reconciled_at) return false
    return banks.some(a => t.timestamp > a.last_reconciled_at && (!a.last4 || !t.last4))
  })
}

/**
 * Money you have minus what you owe on cards. A cash account never counts below zero (that only
 * means cash you already had was never entered). All inputs are plain objects; txs = every live row.
 * `passing` = N10 record summaries: money held for lenders is not yours (see heldDeduction).
 */
export const netWorth = ({ accounts, cards, txs, passing = [] }) => {
  const balances = accounts.map(a => ({ id: a.id, type: a.type, unknown: !!a.no_balance, balance: round(accountBalance(a, txs)) }))
  const unmatched = unmatchedWithdrawals(accounts, txs)
  const unmatchedById = new Set(unmatched.map(t => t.id))
  // A reversed withdrawal has already left the pocket again, so it is no longer counted twice.
  const reversed = txs.filter(t => !t.is_deleted && t.type === 'REFUND' && !t.account_id && t.to_account_id && isTransfer(t) &&
    unmatchedById.has(t.linked_transaction_id))
  const unmatchedCash = round(unmatched.reduce((s, t) => s + t.amount, 0) - reversed.reduce((s, t) => s + t.amount, 0))
  const assets = round(balances.reduce((s, a) => (a.unknown ? s : s + (a.type === 'CASH' ? Math.max(a.balance, 0) : a.balance)), 0) - unmatchedCash)
  const cardDues = cards.map(c => ({ id: c.id, ...cardDue(c, txs) }))
  const dues = round(cardDues.reduce((s, d) => s + d.outstanding, 0))
  const lenders = heldDeduction(passing, cardDues)
  return { total: round(assets - dues - lenders.deducted), assets, dues, heldForLender: lenders.held, heldDeducted: lenders.deducted, balances, cardDues, unmatchedCash, unmatchedIds: unmatched.map(t => t.id) }
}
