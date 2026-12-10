// N23 Voyage set-up: what the five steps accept, and what they turn into. Pure.
// The household budget becomes the app's one overall budget (plus a budget per line), the loans become
// ordinary loan rows, and nothing is saved until the user says so.
import { parseAmount } from '../utils/format'
import { OVERALL } from './Budgets'
import { estimateOwed } from './Voyage'

const DAY = 86400000
const MAX_RATE = 60 // percent a year: above this it is almost surely a typing slip

/** The household lines, each mapped to a category the app already has. */
export const BUDGET_LINES = [
  { key: 'rent', label: 'Rent', category: 'Housing' },
  { key: 'groceries', label: 'Groceries', category: 'Food & Dining' },
  { key: 'utilities', label: 'Utilities', category: 'Bills & Utilities' },
  { key: 'school', label: 'School or childcare', category: 'Family & Education' },
  { key: 'transport', label: 'Transport', category: 'Transport' },
  { key: 'medical', label: 'Medical', category: 'Healthcare' },
  { key: 'other', label: 'Other', category: 'Other' },
]

/**
 * values: { rent: '18000', groceries: '7,000', ... } as typed. A blank line is zero. A line that is not a
 * positive number is a problem, not zero.
 * Returns { lines: [{ key, category, amount }], total, problem }.
 */
export const budgetFromLines = (values = {}) => {
  const lines = []
  let problem = null
  for (const line of BUDGET_LINES) {
    const text = (values[line.key] || '').trim()
    if (!text) continue
    const amount = parseAmount(text)
    if (amount === null) { problem = problem || `${line.label}: type an amount, or leave it blank.`; continue }
    lines.push({ key: line.key, category: line.category, amount })
  }
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100
  return { lines, total, problem }
}

/** The budget rows to save: one overall budget, then one per line. */
export const budgetRows = (lines, total) => [{ category: OVERALL, amount: total }, ...lines.map(l => ({ category: l.category, amount: l.amount }))]

/** Take-home pay: a positive amount, or a plain reason it is not. */
export const incomeFrom = (text) => {
  const t = (text || '').trim()
  if (!t) return { value: null, problem: 'Type your monthly take-home pay.' }
  const value = parseAmount(t)
  if (value === null) return { value: null, problem: 'Type an amount above zero.' }
  return { value, problem: null }
}

// Credit cards are not here: a card's own dues are already counted from Banks and cards.
export const LOAN_TYPES = [
  { key: 'home', label: 'Home loan' },
  { key: 'vehicle', label: 'Vehicle loan' },
  { key: 'personal', label: 'Personal loan' },
  { key: 'education', label: 'Education loan' },
  { key: 'gold', label: 'Gold loan' },
  { key: 'other', label: 'Other loan' },
]

const optionalAmount = (text) => {
  const t = (text || '').trim()
  if (!t) return { value: null, bad: false }
  const v = parseAmount(t)
  return v === null ? { value: null, bad: true } : { value: v, bad: false }
}

/**
 * values: { type, name, emi, rate, lastEmi (a time or null), owed, borrowed } as typed.
 * Returns { fields, problem }: `fields` are ready for createLoan, `problem` is the first thing wrong.
 * An interest rate, a last EMI date, the lender's "still owed" and the original amount are all optional; the
 * more are given, the better the leak and its patch are drawn. Nothing is guessed here.
 */
export const loanDraftFrom = (values, now = Date.now()) => {
  const type = LOAN_TYPES.find(t => t.key === values.type)
  if (!type) return { fields: null, problem: 'Choose what kind of loan it is.' }
  const emi = parseAmount(values.emi || '')
  if (emi === null) return { fields: null, problem: 'Type the monthly EMI.' }

  let rate = null
  const rateText = (values.rate || '').trim().replace(',', '.')
  if (rateText) {
    rate = Number(rateText)
    if (!Number.isFinite(rate) || rate < 0 || rate > MAX_RATE) return { fields: null, problem: `Type a yearly rate between 0 and ${MAX_RATE}, or leave it blank.` }
  }
  const owed = optionalAmount(values.owed)
  if (owed.bad) return { fields: null, problem: 'Still owed: type an amount, or leave it blank.' }
  const borrowed = optionalAmount(values.borrowed)
  if (borrowed.bad) return { fields: null, problem: 'Original amount: type an amount, or leave it blank.' }
  if (owed.value !== null && borrowed.value !== null && owed.value > borrowed.value) return { fields: null, problem: 'Still owed cannot be more than the original amount.' }

  const end = values.lastEmi === null || values.lastEmi === undefined ? null : Number(values.lastEmi)
  if (end !== null && !Number.isFinite(end)) return { fields: null, problem: 'Choose the last EMI date again.' }
  if (end !== null && end + DAY < now) return { fields: null, problem: 'That date has passed. Choose when the last EMI is due.' }

  const name = (values.name || '').trim()
  if (name.length > 40) return { fields: null, problem: 'Keep the name to 40 letters.' }
  return {
    fields: {
      lender: name || type.label, emi_amount: emi, interest_rate: rate, end_date: end,
      owed_amount: owed.value, owed_at: owed.value === null ? null : now, borrowed: borrowed.value,
    },
    problem: null,
  }
}

/** Live while typing: what is still owed, so the form can say "about X, estimated" before saving. */
export const liveOwed = (fields, now = Date.now()) => {
  if (!fields) return null
  return estimateOwed({ owed: fields.owed_amount, emi_amount: fields.emi_amount, end_date: fields.end_date, interest_rate: fields.interest_rate }, now)
}
