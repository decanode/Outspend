// Balance self-check (N8): compare the balance a bank message states with the app's balance at that
// same moment. Nothing is stored twice: the figure is read from the saved message when asked, so the
// newest message wins whatever order messages were imported in.
import { accountBalance } from './Analytics'
import { extractStatedBalance } from './RegexEngine'
import { isSmsRow } from './DuplicateGuard'
import { smsExternalId } from '../utils/hash'
import { getRegion, isForeignCurrency } from '../regions'

const TOLERANCE = 0.005

// A shared (pasted) message carries the time it was shared, not the time of the balance.
const isShared = (t) => t.captured_via === 'SHARED' || t.external_id === smsExternalId('SHARED', 0, t.raw_text)

/**
 * The newest balance a bank message states for this account, matched by last4 only.
 * { amount, at, txId } or null.
 */
export const latestStatedBalance = (account, txs, region = getRegion()) => {
  const rows = txs
    .filter(t => t.last4 === account.last4 && !t.card_id && (!t.account_id || t.account_id === account.id) &&
      // A hidden second message is still a true bank statement; a payment the user deleted is not used.
      (!t.is_deleted || t.dup_state === 'MERGED') && isSmsRow(t) && !isForeignCurrency(t) && !isShared(t))
    .sort((a, b) => b.timestamp - a.timestamp)
  for (const t of rows) {
    const amount = extractStatedBalance(t.raw_text, region)
    if (amount !== null) return { amount, at: t.timestamp, txId: t.id }
  }
  return null
}

/**
 * status: 'match' | 'gap'  the two can be compared (gap = bank - app)
 *         'older'          you set the balance after the bank's latest figure
 *         'ambiguous'      another account or card has the same last4
 *         'none'           no last4, a cash account, or no balance in any message
 */
export const balanceCheck = (account, txs, { accounts = [], cards = [] } = {}) => {
  if (!account.last4 || account.type === 'CASH' || account.no_balance) return { status: 'none' }
  if ([...accounts, ...cards].some(o => o.id !== account.id && o.last4 === account.last4)) return { status: 'ambiguous' }
  const stated = latestStatedBalance(account, txs)
  if (!stated) return { status: 'none' }
  const base = { stated: stated.amount, at: stated.at, txId: stated.txId }
  if (stated.at <= account.last_reconciled_at) return { status: 'older', ...base }
  const appBalance = Math.round(accountBalance(account, txs.filter(t => t.timestamp <= stated.at)) * 100) / 100
  const gap = Math.round((stated.amount - appBalance) * 100) / 100
  return { status: Math.abs(gap) < TOLERANCE ? 'match' : 'gap', ...base, appBalance, gap }
}
