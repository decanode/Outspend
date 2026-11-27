import { Q } from '@nozbe/watermelondb'
import { col, toPlain } from './util'
import { database } from '../db'
import { findTransferPairs, TRANSFER_PAIR_WINDOW_MS } from '../services/TransferDetector'
import { updateTransaction } from './transactions'
import { isPassRow } from '../services/MoneyKind'

/**
 * Pair up equal debits/credits between your own accounts and cards. Looks at the last
 * `days` days of rows nobody has judged yet. Returns the number of rows marked.
 */
export const reconcileTransfers = async (days = 45) => {
  const since = Date.now() - days * 86400000 - TRANSFER_PAIR_WINDOW_MS
  const rows = await col('transactions').query(Q.where('is_deleted', false), Q.where('timestamp', Q.gte(since))).fetch()
  const pairs = findTransferPairs(rows.map(toPlain))
  if (!pairs.length) return 0
  const ids = new Set(pairs.flatMap(p => [p.debitId, p.creditId]))
  await database.write(() =>
    database.batch(...rows.filter(r => ids.has(r.id)).map(r => r.prepareUpdate(t => { t.transfer = 'AUTO'; t.updated_at = Date.now() })))
  )
  return ids.size
}

/** The user's call always wins over detection. A reversal of a cash withdrawal follows its withdrawal. */
export const setTransferFlag = async (tx, isTransfer) => {
  if (isPassRow(tx)) return
  const flag = isTransfer ? 'USER' : 'NOT'
  // The switch is the newest choice, so an earlier chosen kind is dropped.
  const patch = { transfer: flag, kind: null, kind_source: null }
  await updateTransaction(tx, patch)
  if (!tx.to_account_id || tx.type !== 'DEBIT') return
  const reversals = await col('transactions')
    .query(Q.where('linked_transaction_id', tx.id), Q.where('to_account_id', Q.notEq(null))).fetch()
  for (const r of reversals) await updateTransaction(r, patch)
}
