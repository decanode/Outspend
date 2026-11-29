// Words and view rules for the "Money passing through" screens (N10). Pure: no database, no React.
// All money rules stay in PassThrough.js.
import { formatMoney } from '../regions'
import { parseSignedAmount, formatDate } from '../utils/format'
import { ROLE, isInRole, outstandingFor, suggestedSplit, legTotal } from './PassThrough'
import { PASS_SOURCE, passedOf, roundMoney } from './MoneyKind'

const EPS = 0.0005

export const ROLE_LABELS = {
  BORROWED: 'Money I borrowed',
  LENT: 'Money I passed on',
  RETURNED: 'Money returned to me',
  REPAID: 'Money I repaid',
}

export const EXTRA_LABEL = 'Interest or fee'

export const rolesFor = (txType) => (txType === 'DEBIT' ? [ROLE.LENT, ROLE.REPAID] : [ROLE.BORROWED, ROLE.RETURNED])

/** The likely role of a payment, from its direction and where the record stands (null = new record). */
export const presetRole = (txType, summary = null) => {
  if (txType === 'DEBIT') return summary && summary.youOwe > 0 && summary.lent > 0 ? ROLE.REPAID : ROLE.LENT
  if (!summary) return ROLE.BORROWED
  return summary.personOwes > 0 || (summary.borrowed > 0 && summary.lent > 0) ? ROLE.RETURNED : ROLE.BORROWED
}

/** A record that does not exist yet. */
export const EMPTY_SUMMARY = Object.freeze({ personOwes: 0, youOwe: 0, borrowed: 0, lent: 0 })

/**
 * First values for the two boxes. When nothing is outstanding for a return or repayment, the money
 * is not assumed to be interest: it all starts as the main amount.
 */
export const prefillSplit = (summary, role, available) => {
  const comesBack = role === ROLE.RETURNED || role === ROLE.REPAID
  if (comesBack && !(outstandingFor(summary, role) > 0)) return { principal: available, extra: 0 }
  const split = suggestedSplit(summary, role, available)
  return { principal: roundMoney(split.principal), extra: roundMoney(split.extra) }
}

const typed = (text) => {
  if (!String(text || '').trim()) return 0
  const n = parseSignedAmount(text)
  return Number.isFinite(n) && n >= 0 ? roundMoney(n) : NaN
}

/**
 * Read the two typed boxes. available = most that may be used of a payment (null for a hand entry).
 * -> { ok, principal, extra, total, error }
 */
export const checkSplit = (principalText, extraText, available = null) => {
  const principal = typed(principalText)
  const extra = typed(extraText)
  const total = roundMoney(principal + extra)
  const bad = (error) => ({ ok: false, principal, extra, total, error })
  if (Number.isNaN(total)) return bad('Enter amounts as numbers, 0 or more.')
  if (!(total > 0)) return bad('Enter an amount greater than 0.')
  if (available !== null && total > available + EPS) return bad(`Only ${formatMoney(available)} of this payment can be used.`)
  return { ok: true, principal, extra, total, error: null }
}

/** What happens to the part of a payment that is not used. */
export const restText = (total, available) => {
  const rest = roundMoney(available - total)
  return rest > EPS ? `The other ${formatMoney(rest)} counts as it normally would.` : ''
}

export const ACCOUNT_NOTE = 'Choosing an account changes its balance: money in is added, money out is taken away. Pick "No account" if you do not want any balance to change.'
export const NO_ACCOUNT_BORROW_WARNING = 'With no account, no balance goes up, but borrowed money that you still hold for the lender is taken off your Money total. If this money is in your bank or cash, choose that account.'

export const needsNoAccountWarning = (role, accountId) => role === ROLE.BORROWED && !accountId

/** True when money is still held while a hand-entered borrowing moved no account. */
export const hasUnplacedBorrowing = (summary) =>
  summary.held > 0 && summary.legs.some(l => l.active && l.is_hand && l.role === ROLE.BORROWED && !l.mirror_id)

export const DUES_QUESTION = 'Does the amount due on this card already include this money?'
export const DUES_HELP = 'Choose Yes if you took it on this card, so the card bill includes it: it is then not taken off your Money total twice. Choose No if the card amount due does not include it.'
export const CARD_REPAY_NOTE = 'When you pay the card bill, add that payment here as money you repaid. If you do not, the money stays taken off your total.'

/** Why the record form cannot be saved, or null. inDues: true, false or null (not answered). */
export const recordFormError = ({ title, cardId, inDues }) => {
  if (!String(title || '').trim()) return 'Give this record a name.'
  if (cardId && inDues !== true && inDues !== false) return 'Answer whether the card amount due already includes this money.'
  return null
}

export const NET_RULE = 'While a record is open, interest and fees count nowhere. When it closes, only the difference counts: income if you received more than you paid, spending if you paid more.'

export const netLines = (s) => {
  if (!(s.extraReceived > 0) && !(s.extraPaid > 0)) return [NET_RULE]
  const lines = [`Interest and fees received: ${formatMoney(s.extraReceived)}. Paid: ${formatMoney(s.extraPaid)}.`]
  if (!s.closed) lines.push(NET_RULE)
  else if (s.net > EPS) lines.push(`The difference, ${formatMoney(s.net)}, counts as income.`)
  else if (s.net < -EPS) lines.push(`The difference, ${formatMoney(-s.net)}, counts as spending.`)
  else lines.push('They are equal, so nothing is counted.')
  return lines
}

export const figures = (s) => [
  { key: 'person', label: 'They owe you', value: formatMoney(s.personOwes) },
  { key: 'you', label: 'You owe', value: formatMoney(s.youOwe) },
  { key: 'held', label: 'Held for lender', value: formatMoney(s.held) },
]

export const nextStep = (s) => {
  if (s.problems.length) return 'Check this: an entry is no longer counted.'
  if (s.closed) return 'Closed. Nothing left to do.'
  if (!s.legs.length) return 'Next: add the money you borrowed or passed on.'
  if (s.over.returned > EPS) return `${formatMoney(s.over.returned)} more came back than was passed on. If it is interest, move it to "${EXTRA_LABEL}".`
  if (s.over.repaid > EPS) return `You repaid ${formatMoney(s.over.repaid)} more than you borrowed. If it is interest, move it to "${EXTRA_LABEL}".`
  if (s.askReturned) return 'Has the money come back?'
  if (s.borrowed > 0 && s.lent === 0 && s.youOwe > 0) return 'Next: add the money when you pass it on, or when you repay it.'
  if (s.personOwes > 0) return 'Next: mark it returned when it comes back.'
  if (s.youOwe > 0) return 'Next: mark it repaid when you pay the lender.'
  if (s.balanced) return 'All settled. You can close it.'
  return 'Open.'
}

/** Open records (newest first) and closed ones. */
export const splitRecords = (summaries) => {
  const sorted = [...summaries].sort((a, b) => b.record.created_at - a.record.created_at)
  return { open: sorted.filter(s => !s.closed), closed: sorted.filter(s => s.closed) }
}

export const whoLine = (record) =>
  [record.person && `Passed to ${record.person}`, record.lender && `From ${record.lender}`].filter(Boolean).join(', ')

const PROBLEM_TEXT = {
  missing: 'The linked payment can no longer be found.',
  deleted: 'The linked payment was deleted. Restore it, or unlink it here.',
  foreign: 'The linked payment is in another currency, which cannot be used here.',
  direction: 'The linked payment now goes the other way (money in instead of out, or the reverse).',
  cash_move: 'The linked payment is now a cash withdrawal, which only moves your own money.',
  too_big: 'The linked payment is now smaller than the amount used here. Change the amounts or unlink it.',
  loan_received: 'The linked payment is now marked as a loan you received.',
  loan_payment: 'This payment is linked to one of your loans.',
}

export const problemText = (problem) => (problem ? `Not counted. ${PROBLEM_TEXT[problem] || 'This entry needs a look.'}` : null)

const FAIL_TEXT = {
  title: 'Give this record a name.',
  amount: 'Enter an amount greater than 0.',
  too_big: 'That is more than is left of this payment.',
  account: 'That account can no longer be found.',
  no_match: 'These two no longer match.',
  not_closed: 'This record is not closed.',
  not_balanced: 'It can close only when nothing is owed either way.',
  already_written_off: 'Undo the earlier write-off first.',
  nothing_owed: 'Nothing is owed to you.',
}

export const failText = (reason) => FAIL_TEXT[reason] || (PROBLEM_TEXT[reason] ? 'This payment cannot be used here.' : 'That could not be saved.')

/** One leg as the record page shows it. byId: payments by id. */
export const legView = (leg, byId) => {
  const tx = leg.txId ? byId.get(leg.txId) : null
  let from = tx ? `Payment: ${tx.merchant}` : 'Linked payment'
  if (leg.is_hand) from = leg.mirror_id ? 'Entered by hand, moves an account balance' : 'Entered by hand, no account'
  return {
    id: leg.id,
    title: ROLE_LABELS[leg.role],
    amount: `${isInRole(leg.role) ? '+' : '-'}${formatMoney(legTotal(leg))}`,
    detail: [formatDate(leg.at), from, leg.extra > 0 && `includes ${formatMoney(leg.extra)} interest or fee`].filter(Boolean).join(', '),
    problem: problemText(leg.problem),
    isHand: !!leg.is_hand,
    // A payment that cannot be used at all can only be unlinked; one that shrank can be re-split.
    canEdit: !leg.problem || leg.problem === 'too_big',
  }
}

/** Roles worth searching payments for, given where the record stands. */
export const suggestionRoles = (s) => {
  if (s.closed) return []
  return [
    s.lent > 0 && s.borrowed === 0 && ROLE.BORROWED,
    s.borrowed > 0 && s.lent === 0 && ROLE.LENT,
    s.personOwes > 0 && ROLE.RETURNED,
    s.youOwe > 0 && ROLE.REPAID,
  ].filter(Boolean)
}

export const reasonText = (reasons) =>
  reasons.map(r => (r === 'amount' ? 'amount fits' : 'name matches')).join(' and ')

const dayWords = (days) => {
  if (days < -1) return `${-days} days ago`
  if (days === -1) return 'yesterday'
  if (days === 0) return 'today'
  return days === 1 ? 'tomorrow' : `in ${days} days`
}

/** Today lines from PassThrough.dueSoon(). */
export const dueLines = (items) => items.map(d => {
  const amount = d.amount > 0 ? `${formatMoney(d.amount)} ` : 'Money '
  const verb = d.days < 0 ? 'was due' : 'due'
  return {
    key: `${d.recordId}_${d.side}`,
    recordId: d.recordId,
    title: d.title,
    text: d.side === 'return' ? `${amount}${verb} back ${dayWords(d.days)}` : `${amount}to repay, ${verb} ${dayWords(d.days)}`,
    overdue: d.days < 0,
  }
})

/** The hero line about held money, or null. */
export const heldNote = ({ heldForLender, heldDeducted }) => {
  if (!(heldForLender > 0)) return null
  const held = `Held for lenders: ${formatMoney(heldForLender)}`
  if (!(heldDeducted > 0)) return `${held}, already inside your card dues`
  if (heldDeducted < heldForLender - EPS) return `${held}. ${formatMoney(heldDeducted)} is taken off; the rest is inside card dues`
  return `${held}, taken off this total`
}

/** Which record a payment or an app-made row belongs to: ids, without repeats. */
export const recordIdsFor = (tx, summaries) => {
  if (tx.source === PASS_SOURCE.NET) {
    const key = String(tx.external_id || '')
    return summaries.filter(s => key === `pass_net_${s.id}` || key === `pass_off_${s.id}`).map(s => s.id)
  }
  return summaries.filter(s => s.legs.some(l => (tx.source === PASS_SOURCE.HAND ? l.mirror_id === tx.id : l.txId === tx.id || l.transaction_id === tx.id))).map(s => s.id)
}

export const EDIT_LINKED_NOTE = 'Part of this payment is in a passing-through record. If you make the amount smaller than that part, or change money in to money out, the record stops counting it and the whole payment counts again.'
export const DELETE_LINKED_NOTE = 'Part of this payment is in a passing-through record. If you delete it, the record stops counting it and what is owed there changes. If you restore the payment, it comes back.'

export const deletedMessage = (tx) =>
  (passedOf(tx) > 0 ? 'Deleted. Its passing-through record no longer counts it' : 'Transaction deleted')

export const splitRefusedText = (tx) =>
  (passedOf(tx) > 0 ? `${formatMoney(passedOf(tx))} of this is passing through, so your share cannot be less than that.` : 'Those amounts do not fit this payment.')
