import { createTransaction } from './transactions'
import { recordCashPayment, recordCashWithdrawal } from './cash'

/** Save a new entry from quick add (services/EntryInput.buildEntry). extra: { source, raw_text }. */
export const saveNewEntry = ({ cash, withdrawal, ...values }, extra = {}) => {
  if (withdrawal) {
    return recordCashWithdrawal({ amount: values.amount, fromAccountId: values.account_id, cardId: values.card_id, timestamp: values.timestamp })
  }
  const fields = { ...values, ...extra }
  return cash ? recordCashPayment(fields) : createTransaction(fields)
}
