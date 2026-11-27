import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain } from './util'
import { fetchPassSummaries } from './pass'
import { balanceCheck } from '../services/BalanceCheck'
import { netWorth, cardDue } from '../services/CardDues'

const lists = async () => {
  const [accounts, cards] = await Promise.all([col('accounts').query().fetch(), col('credit_cards').query().fetch()])
  return { accounts: accounts.map(toPlain), cards: cards.map(toPlain) }
}

const rowsForCheck = async (account) => {
  const clauses = [Q.where('account_id', account.id), Q.where('to_account_id', account.id)]
  if (account.last4) clauses.push(Q.where('last4', account.last4))
  return (await col('transactions').query(Q.or(...clauses)).fetch()).map(toPlain)
}

/** [{ accountId, status, stated, at, txId, appBalance, gap }] for every account. */
export const listBalanceChecks = async () => {
  const { accounts, cards } = await lists()
  return Promise.all(accounts.map(async a => ({ accountId: a.id, ...balanceCheck(a, await rowsForCheck(a), { accounts, cards }) })))
}

export const getBalanceCheck = async (accountId) =>
  (await listBalanceChecks()).find(c => c.accountId === accountId) || { accountId, status: 'none' }

/**
 * The user accepts the bank's figure: it becomes the baseline at the time of the message, so later
 * payments still apply on top. Checks again first; null when there is no gap. Returns undo data.
 */
export const acceptStatedBalance = async (accountId) => {
  const check = await getBalanceCheck(accountId)
  if (check.status !== 'gap') return null
  const account = await col('accounts').find(accountId)
  const previous = { balance: account.balance, last_reconciled_at: account.last_reconciled_at }
  await database.write(() => account.update(a => { a.balance = check.stated; a.last_reconciled_at = check.at }))
  return { accountId, previous }
}

export const undoAcceptedBalance = async ({ accountId, previous }) => {
  const account = await col('accounts').find(accountId)
  await database.write(() => account.update(a => { Object.assign(a, previous) }))
}

export const getNetWorth = async () => {
  const { accounts, cards } = await lists()
  const txs = (await col('transactions').query(Q.where('is_deleted', false)).fetch()).map(toPlain)
  return netWorth({ accounts, cards, txs, passing: await fetchPassSummaries() })
}

export const getCardDue = async (cardId) => {
  const card = toPlain(await col('credit_cards').find(cardId))
  const rows = await col('transactions').query(Q.where('is_deleted', false), Q.where('card_id', cardId)).fetch()
  return cardDue(card, rows.map(toPlain))
}
