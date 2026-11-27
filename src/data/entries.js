import { createTransaction } from './transactions'
import { recordCashPayment, recordCashWithdrawal } from './cash'
import { setPayeeUsual } from './kinds'

/** Save a new entry from quick add (services/EntryInput.buildEntry). extra: { source, raw_text }. */
export const saveNewEntry = async ({ cash, withdrawal, rememberKind, ...values }, extra = {}) => {
  if (withdrawal) {
    return recordCashWithdrawal({ amount: values.amount, fromAccountId: values.account_id, cardId: values.card_id, timestamp: values.timestamp })
  }
  const fields = { ...values, ...extra }
  const tx = await (cash ? recordCashPayment(fields) : createTransaction(fields))
  if (rememberKind && values.kind) {
    await setPayeeUsual(tx, {
      kind: values.kind, category: values.category || undefined, sub: values.category_sub, remember: true,
    })
  }
  return tx
}
