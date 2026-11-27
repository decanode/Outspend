import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain, watch } from './util'
import { accountBalance } from '../services/Analytics'
import { pocketAccount, isCashWithdrawal, isCashReversal, CASH_MERCHANT } from '../services/CashPocket'
import { getSettings, updateSettings } from '../services/Settings'
import { isPassRow } from '../services/MoneyKind'
import { createTransaction, updateTransaction } from './transactions'

const POCKET_NAME = 'Cash'

/** Every live row that can move a balance. A withdrawal from an untracked bank only has to_account_id. */
export const observeBalanceMovements = () =>
  watch(col('transactions').query(
    Q.where('is_deleted', false),
    Q.or(Q.where('account_id', Q.notEq(null)), Q.where('card_id', Q.notEq(null)), Q.where('to_account_id', Q.notEq(null)))
  ))

export const getCashPocket = async () => {
  const [accounts, settings] = await Promise.all([col('accounts').query().fetch(), getSettings()])
  return pocketAccount(accounts, settings.cashPocketId)
}

export const setCashPocket = (accountId) => updateSettings({ cashPocketId: accountId })

/** A new empty pocket, ready to be put in a batch. Rows dated at or before `baselineAt` do not change it. */
export const preparePocket = (baselineAt) =>
  col('accounts').prepareCreate(a => {
    a.name = POCKET_NAME
    a.type = 'CASH'
    a.balance = 0
    a.last_reconciled_at = baselineAt
    a.last4 = null
    a.created_at = Date.now()
  })

export const ensureCashPocket = async (baselineAt = Date.now()) => {
  const existing = await getCashPocket()
  if (existing) return existing
  const pocket = await database.write(async () => {
    const record = preparePocket(baselineAt)
    await database.batch(record)
    return record
  })
  await setCashPocket(pocket.id)
  return pocket
}

const movementsFor = async (accountId) =>
  (await col('transactions').query(
    Q.where('is_deleted', false),
    Q.or(Q.where('account_id', accountId), Q.where('to_account_id', accountId))
  ).fetch()).map(toPlain)

/** { account, balance, negative } or null. negative = cash was spent that the app never saw arrive. */
export const getCashSummary = async () => {
  const account = await getCashPocket()
  if (!account) return null
  const balance = accountBalance(toPlain(account), await movementsFor(account.id))
  return { account, balance, negative: balance < 0 }
}

/**
 * The user counted their cash; the count becomes the new baseline. With countGapAsSpend, missing
 * cash is also saved as one cash payment (dated at the baseline, so it is not taken off twice).
 * Returns what undoCashAdjustment needs.
 */
export const adjustCashPocket = async (actual, { countGapAsSpend = false, now = Date.now() } = {}) => {
  const pocket = await ensureCashPocket(now)
  const before = accountBalance(toPlain(pocket), await movementsFor(pocket.id))
  const previous = { balance: pocket.balance, last_reconciled_at: pocket.last_reconciled_at }
  const gap = Math.round((actual - before) * 100) / 100
  let spendTxId = null
  if (countGapAsSpend && gap < 0) {
    const tx = await createTransaction({
      amount: -gap, merchant: 'Cash spending', type: 'DEBIT', timestamp: now, account_id: pocket.id, payment_mode: 'CASH',
    })
    spendTxId = tx.id
  }
  await database.write(() => pocket.update(a => { a.balance = actual; a.last_reconciled_at = now }))
  return { accountId: pocket.id, previous, gap, spendTxId }
}

export const undoCashAdjustment = async ({ accountId, previous, spendTxId }) => {
  const account = await col('accounts').find(accountId)
  await database.write(() => account.update(a => { Object.assign(a, previous) }))
  if (spendTxId) await updateTransaction(await col('transactions').find(spendTxId), { is_deleted: true })
}

export const recordCashPayment = async (fields) => {
  const pocket = await ensureCashPocket((fields.timestamp || Date.now()) - 1)
  return createTransaction({ ...fields, type: fields.type || 'DEBIT', account_id: pocket.id, card_id: null, payment_mode: 'CASH' })
}

/** A withdrawal entered by hand. A later bank message for it is merged into this row. */
export const recordCashWithdrawal = async ({ amount, fromAccountId = null, cardId = null, timestamp = Date.now() }) => {
  const pocket = await ensureCashPocket(timestamp - 1)
  return createTransaction({
    amount, merchant: CASH_MERCHANT, type: 'DEBIT', timestamp, account_id: fromAccountId, card_id: cardId,
    payment_mode: 'ATM', transfer: 'USER', to_account_id: pocket.id,
  })
}

/** Say which account a withdrawal came from (see netWorth().unmatchedIds). */
export const assignWithdrawalSource = async (txId, accountId) => {
  const tx = await col('transactions').find(txId)
  if (isPassRow(tx)) return
  await updateTransaction(tx, { account_id: accountId })
  // Money given back for this withdrawal returns to the same account.
  const reversals = await col('transactions')
    .query(Q.where('linked_transaction_id', txId), Q.where('to_account_id', Q.notEq(null))).fetch()
  for (const r of reversals) await updateTransaction(r, { account_id: accountId })
}

// A payment linked by N10 (or a row it made) never becomes a cash move: that would drop the link.
const passLinked = (t) => isPassRow(t) || t.pass_amount > 0
const oldWithdrawal = (t) => !passLinked(t) && !t.transfer && !t.kind && !t.to_account_id && isCashWithdrawal(t)

/**
 * Withdrawals saved before the cash pocket existed and still counted as spending. Nothing changes
 * until applyAtmHistory. Each: { tx, blocked: null | 'split', addsToPocket }.
 */
export const listAtmHistoryCandidates = async () => {
  const [rows, splits, pocket] = await Promise.all([
    col('transactions').query(Q.where('is_deleted', false), Q.where('type', 'DEBIT'), Q.sortBy('timestamp', Q.desc)).fetch(),
    col('splits').query().fetch(),
    getCashPocket(),
  ])
  const split = new Set(splits.map(s => s.transaction_id))
  return rows.filter(oldWithdrawal).map(tx => ({
    tx,
    blocked: split.has(tx.id) || (tx.my_share !== null && tx.my_share !== undefined) ? 'split' : null,
    // Without a pocket yet, the new one starts empty today, so old cash does not reappear in it.
    addsToPocket: !!pocket && !tx.currency && tx.timestamp > pocket.last_reconciled_at,
  }))
}

/** Treat the chosen old withdrawals (and their reversals) as cash moves. Returns the number of rows changed. */
export const applyAtmHistory = async (ids) => {
  const wanted = new Set(ids)
  const chosen = (await listAtmHistoryCandidates()).filter(c => !c.blocked && wanted.has(c.tx.id)).map(c => c.tx)
  if (!chosen.length) return 0
  const pocket = await ensureCashPocket(Date.now())
  const chosenIds = new Set(chosen.map(t => t.id))
  const reversals = (await col('transactions').query(Q.where('is_deleted', false), Q.where('type', 'REFUND')).fetch())
    .filter(r => chosenIds.has(r.linked_transaction_id) && !passLinked(r) && !r.transfer && isCashReversal(r))
  const rows = [...chosen, ...reversals]
  await database.write(() =>
    database.batch(...rows.map(t => t.prepareUpdate(r => {
      r.transfer = 'AUTO'
      r.to_account_id = r.currency ? null : pocket.id
      r.cash_rule = 'HISTORY'
      r.updated_at = Date.now()
    })))
  )
  return rows.length
}

/** Old rows the user applied the rule to (for undo). */
export const listAppliedAtmHistory = () =>
  col('transactions').query(Q.where('cash_rule', 'HISTORY'), Q.sortBy('timestamp', Q.desc)).fetch()

/** Put applied rows back as they were. No ids = all of them. A later choice of the user's is kept. */
export const undoAtmHistory = async (ids = null) => {
  const wanted = ids && new Set(ids)
  const applied = await listAppliedAtmHistory()
  const rows = applied.filter(t => !wanted || wanted.has(t.id) || wanted.has(t.linked_transaction_id))
  if (!rows.length) return 0
  await database.write(() =>
    database.batch(...rows.map(t => t.prepareUpdate(r => {
      if (r.transfer === 'AUTO') r.transfer = null
      r.to_account_id = null
      r.cash_rule = null
      r.updated_at = Date.now()
    })))
  )
  return rows.length
}
