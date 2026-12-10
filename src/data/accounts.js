import { col, watch } from './util'
import { database } from '../db'
import { createTransaction } from './transactions'

export const observeAccounts = () => watch(col('accounts').query())
export const observeCards = () => watch(col('credit_cards').query())

export const createAccount = ({ name, type, balance, last4, bank = null, aliases = null, card_digits = null, no_balance = false }) =>
  database.write(() =>
    col('accounts').create(a => {
      const now = Date.now()
      a.name = name.trim()
      a.type = type
      a.balance = balance || 0 // opening balance
      a.last_reconciled_at = now
      a.last4 = last4 || null
      a.created_at = now
      a.bank = bank || null
      a.aliases = aliases || null
      a.card_digits = card_digits || null
      a.no_balance = !!no_balance
    })
  )

export const updateAccount = (account, patch) => database.write(() => account.update(a => Object.assign(a, patch)))

/** The user states the real balance: it becomes the new baseline from now on. */
export const reconcileAccount = (account, actualBalance) =>
  updateAccount(account, { balance: actualBalance, last_reconciled_at: Date.now(), no_balance: false })

export const deleteAccount = (account) => database.write(() => account.destroyPermanently())

export const createCard = ({ name, limit, last4, billing_day, opening_due = null, bank = null, aliases = null }) =>
  database.write(() =>
    col('credit_cards').create(c => {
      c.name = name.trim()
      c.limit = limit || 0 // 0 = not known
      c.bank = bank || null
      c.aliases = aliases || null
      c.current_spend = 0
      c.last4 = last4 || null
      c.billing_day = billing_day || 1
      if (Number.isFinite(opening_due)) {
        c.opening_due = opening_due
        c.opening_due_at = Date.now()
      }
    })
  )

export const updateCard = (card, patch) => database.write(() => card.update(c => Object.assign(c, patch)))
/** The user states what is owed right now; later card spends and payments apply on top. */
export const setCardDue = (card, amount, now = Date.now()) => updateCard(card, { opening_due: amount, opening_due_at: now })

/** Back to the estimate from captured messages, or (for undo) to an earlier stated due. */
export const clearCardDue = (card, previous = null) =>
  updateCard(card, previous || { opening_due: null, opening_due_at: null })

/** A bill payment no message reported against the card. */
export const recordCardPayment = (card, amount, timestamp = Date.now()) =>
  createTransaction({
    amount, merchant: `${card.name} payment`, type: 'CREDIT', timestamp, card_id: card.id, transfer: 'USER',
  })

export const deleteCard = (card) => database.write(() => card.destroyPermanently())
