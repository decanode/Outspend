// N19 reads and writes. Nothing here ever changes a transaction, so no total can move.
import { database } from '../db'
import { col, toPlain, watch } from './util'
import { loanPaymentProblem, partsProblem } from '../services/Loans'
import { ownAmount } from '../services/MoneyKind'

const FIELDS = ['lender', 'borrowed', 'emi_amount', 'due_day', 'end_date', 'subscription_id', 'card_id', 'in_card_dues', 'owed_amount', 'owed_at', 'remind', 'interest_rate', 'started_at']

const loans = () => col('loans')
const loanPayments = () => col('loan_payments')

export const observeLoans = () => watch(loans().query())
export const observeLoanPayments = () => watch(loanPayments().query())

export const fetchLoans = async () => (await loans().query().fetch()).map(toPlain)
export const fetchLoanPayments = async () => (await loanPayments().query().fetch()).map(toPlain)

const apply = (row, fields) => {
  for (const key of FIELDS) if (fields[key] !== undefined) row[key] = fields[key]
}

export const createLoan = (fields) => database.write(() =>
  loans().create(l => {
    apply(l, fields)
    l.created_at = Date.now()
  }))

export const updateLoan = (id, fields) => database.write(async () => {
  const loan = await loans().find(id)
  await loan.update(l => apply(l, fields))
})

/** closed: true closes the loan, false reopens it. The statement figure and links stay. */
export const setLoanClosed = (id, closed) => database.write(async () => {
  const loan = await loans().find(id)
  await loan.update(l => { l.closed_at = closed ? Date.now() : null })
})

/** Removes the record and its links. The payments themselves are untouched. */
export const deleteLoan = (id) => database.write(async () => {
  const loan = await loans().find(id)
  const links = (await loanPayments().query().fetch()).filter(p => p.loan_id === id)
  await database.batch(...links.map(p => p.prepareDestroyPermanently()), loan.prepareDestroyPermanently())
})

const partsOf = ({ principal = null, interest = null, fee = null }) => ({ principal, interest, fee })

/**
 * Link a payment the user confirmed. Parts left out stay "not known". One payment belongs to one
 * loan, and never also to a passing-through record. Returns { ok, id? } or { ok: false, reason }.
 */
export const linkLoanPayment = (loanId, transactionId, parts = {}) => database.write(async () => {
  const [links, passLegs, txs] = await Promise.all([
    loanPayments().query().fetch(), col('pass_legs').query().fetch(), col('transactions').query().fetch(),
  ])
  const tx = txs.find(t => t.id === transactionId)
  const problem = loanPaymentProblem(tx ? toPlain(tx) : null)
  if (problem) return { ok: false, reason: problem }
  if (links.some(p => p.transaction_id === transactionId)) return { ok: false, reason: 'linked' }
  if (passLegs.some(l => l.transaction_id === transactionId)) return { ok: false, reason: 'passing' }
  const bad = partsProblem(partsOf(parts), ownAmount(toPlain(tx)))
  if (bad) return { ok: false, reason: bad }
  const row = await loanPayments().create(p => {
    Object.assign(p, partsOf(parts))
    p.loan_id = loanId
    p.transaction_id = transactionId
    p.created_at = Date.now()
  })
  return { ok: true, id: row.id }
})

/** amount: the linked payment's own amount, as the view shows it. */
export const updateLoanPayment = (id, parts, amount) => database.write(async () => {
  const bad = partsProblem(partsOf(parts), amount)
  if (bad) return { ok: false, reason: bad }
  const row = await loanPayments().find(id)
  await row.update(p => { Object.assign(p, partsOf(parts)) })
  return { ok: true }
})

export const unlinkLoanPayment = (id) => database.write(async () => {
  await (await loanPayments().find(id)).destroyPermanently()
})
