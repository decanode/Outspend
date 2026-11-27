// Cash pocket (N6). Taking cash out is not spending: the money moves into a cash account, and it is
// spent when a cash payment is recorded. One row describes the move: it leaves `account_id` and
// arrives in `to_account_id`. Deleting or restoring that row therefore moves both sides together.
import { KIND, effectiveKind } from './MoneyKind'

/** Stands for "the cash pocket" in an ingest plan, before the account id is known. */
export const POCKET = 'POCKET'
export const CASH_MERCHANT = 'Cash withdrawal'

const WITHDRAW_WORD = /\b(?:withdrawn|withdrawal|withdrew|wdl|wdrl|w\/d)\b/i
const ATM_WORD = /\batm\b|\batm(?=[-_/]?(?:wdl|cash|csh))/i
const CASH_PHRASE = /\bcash\s+(?:withdrawal|withdrawn|withdrawl|wdl|wdrl)\b|\batm[-\s_/]*(?:cash|csh|wdl|wdrl)\b|\bcash\b[^;]{0,40}\bwithdrawn\b|\b(?:withdrawn|withdrew)\b[^.;]{0,40}\bcash\b/i
const DEBITED_AT_ATM = /\b(?:debited|txn|transaction)\b[^;]{0,60}?\b(?:at|from|via|thru|through)\s+(?:an?\s+|\+)?atm\b/i
// A charge for using an ATM is real spending and must stay spending.
const FEE = /\b(?:atm|cash|withdrawal|wdl|txn|transaction|decline)\b[^.;]{0,30}\b(?:fees?|charges?|chgs?|chrgs?|penalty|surcharge)\b|\b(?:fees?|charges?|chgs?|chrgs?|penalty|surcharge)\s+(?:of|for|towards|on)\b/i

const mentionsCashAtm = (text) =>
  CASH_PHRASE.test(text) || (ATM_WORD.test(text) && WITHDRAW_WORD.test(text)) || DEBITED_AT_ATM.test(text)

// A purchase message may mention cash or ATMs in its footer; it is still a purchase.
const NOT_CASH = /\b(?:spent|purchased?)\b|\bwithdrawal\s+limit\b/i
const ATM_TXN = /\batm\s*(?:txn|transaction|trxn)\b|\b(?:txn|transaction)\b[^.;]{0,30}\bat\s+(?:an?\s+)?atm\b/i

/** True only when the text clearly says cash was taken out. In doubt it stays an ordinary payment. */
export const isCashWithdrawal = ({ type, raw_text }) =>
  type === 'DEBIT' && !!raw_text && !FEE.test(raw_text) && !NOT_CASH.test(raw_text) && mentionsCashAtm(raw_text)

/** A bank giving back a cash withdrawal that went wrong. */
export const isCashReversal = ({ type, raw_text }) =>
  type === 'REFUND' && !!raw_text && !FEE.test(raw_text) && !NOT_CASH.test(raw_text) &&
  (mentionsCashAtm(raw_text) || ATM_TXN.test(raw_text))

/** A row that currently moves money into (or, for a reversal, out of) a cash account. */
export const isCashMove = (t) => !!t.to_account_id && effectiveKind(t) === KIND.CASH

/** The cash account withdrawals go into: the chosen one, else the oldest cash account. */
export const pocketAccount = (accounts, preferredId = null) => {
  const cash = accounts.filter(a => a.type === 'CASH')
  return cash.find(a => a.id === preferredId) ||
    [...cash].sort((a, b) => (a.created_at || 0) - (b.created_at || 0))[0] || null
}
