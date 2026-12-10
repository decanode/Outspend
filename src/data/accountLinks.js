// N21: re-reads saved bank messages after accounts or cards change, so each payment sits with its
// account. services/AccountMatcher decides; this only loads and writes.
import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { col, toPlain } from './util'
import { createAccount, updateAccount, createCard, updateCard } from './accounts'
import { planRelink, suggestAccounts } from '../services/AccountMatcher'
import { afterChange } from '../services/PostChange'

const load = async () => {
  const [txs, accounts, cards] = await Promise.all([
    col('transactions').query(Q.where('is_deleted', false), Q.where('raw_text', Q.notEq(null))).fetch(),
    col('accounts').query().fetch(),
    col('credit_cards').query().fetch(),
  ])
  return { models: txs, txs: txs.map(toPlain), accounts: accounts.map(toPlain), cards: cards.map(toPlain) }
}

/** Resolves to the number of payments whose account changed. */
export const relinkAccounts = async () => {
  const { models, txs, accounts, cards } = await load()
  const changes = planRelink(txs, accounts, cards)
  if (!changes.length) return 0
  const byId = new Map(models.map(m => [m.id, m]))
  const now = Date.now()
  await database.write(() => database.batch(...changes.map(c => byId.get(c.id).prepareUpdate(r => {
    r.account_id = c.account_id
    r.card_id = c.card_id
    r.link_source = c.link_source
    r.updated_at = now
  }))))
  // Own-account transfers can only be paired once both sides have an account.
  await afterChange().catch(e => console.error('Could not finish after linking accounts', e))
  return changes.length
}

export const loadAccountSuggestions = async () => {
  const { txs, accounts, cards } = await load()
  return suggestAccounts(txs, accounts, cards)
}

/** Saves the account form (new, or the model being edited) and links payments to it. */
export const saveAccountForm = async (editing, values) => {
  if (editing) {
    const { name, type, bank, aliases, last4, card_digits } = values
    await updateAccount(editing, { name: name.trim(), type, bank, aliases, last4, card_digits })
  } else {
    await createAccount(values)
  }
  return relinkAccounts()
}

export const saveCardForm = async (editing, values) => {
  if (editing) await updateCard(editing, { ...values, name: values.name.trim() })
  else await createCard(values)
  return relinkAccounts()
}
