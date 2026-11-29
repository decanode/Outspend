// Pure view logic for money kinds and categories: plain labels, the list suggestion sentence,
// grouping the old-payment review, and what applying it does to totals.
import { KIND, effectiveKind, choosableKinds, isSpendingKind, countedAmount, roundMoney, RULE_KINDS } from './MoneyKind'
import { formatMoney, investedTotal, loanTotal } from './Analytics'
import { categoryInfo, categoryLabel, pickerCategories, isIncomeValue, FOOD_SUBS, UNCATEGORIZED } from '../constants/categories'
import { isForeignCurrency } from '../regions'

const CHOICES = {
  [KIND.SPEND]: ['Spending', 'A purchase or a bill'],
  [KIND.INCOME]: ['Income', 'Salary, interest, rent or other money you earned'],
  [KIND.INVEST]: ['Investment or savings', 'Money you put aside. Not spending'],
  [KIND.TRANSFER]: ['Transfer to myself', 'My own account or card bill. Not spending or income'],
  [KIND.CASH]: ['Cash withdrawal', 'Goes to your cash pocket. Not spending'],
  [KIND.LOAN]: ['Loan or EMI payment', 'Counted in spending, and also shown on its own'],
  [KIND.REFUND]: ['Money back for a purchase', 'Takes the amount off your spending'],
  [KIND.LOAN_IN]: ['Loan received', 'Money you borrowed. Not income or spending'],
}

export const kindLabel = (kind) => (CHOICES[kind] ? CHOICES[kind][0] : 'Spending')

const choice = (kind, type) => {
  const [label, hint] = CHOICES[kind]
  if (kind === KIND.INVEST && type !== 'DEBIT') return { kind, label: 'Money back from an investment', hint: 'Not income and not a refund' }
  return { kind, label, hint }
}

/** The "What was this?" choices for a stored payment: only the ones it can have. */
export const kindChoices = (tx) => choosableKinds(tx).map(k => choice(k, tx.type))

/** A usual kind can be saved for a payee only for these. */
export const canRememberKind = (kind) => RULE_KINDS.includes(kind)

/** The line under "also change earlier payments". preview: data/kinds.previewPayeeUsual(). */
export const earlierText = (preview, withCategory = false) => {
  if (!preview || !preview.matching) return null
  const many = preview.matching === 1 ? '1 earlier payment matches' : `${preview.matching} earlier payments match`
  const changes = preview.kindChanges === 0 ? 'None would change what it counts as.'
    : `${preview.kindChanges} would change what ${preview.kindChanges === 1 ? 'it counts' : 'they count'} as, so past totals change.`
  const copied = withCategory ? 'Their name and category are set to match this one.' : 'Their name is set to this one.'
  return `${many}. ${copied} ${changes}`
}

/** "Food & Dining, Food delivery". Empty text for no category. */
export const categoryWithSub = (value, sub = null) => {
  if (!value) return ''
  const found = FOOD_SUBS.find(s => s.id === sub)
  return found ? `${categoryLabel(value)}, ${found.label}` : categoryLabel(value)
}

/** What a list suggestion ({ current, proposed }) would change, in words. */
export const changeText = ({ current, proposed }) => {
  const parts = []
  if (proposed.kind !== current.kind) parts.push(`Count as ${kindLabel(proposed.kind).toLowerCase()}`)
  if (proposed.category !== current.category || proposed.sub !== current.sub) {
    parts.push(`Category ${categoryWithSub(proposed.category, proposed.sub) || UNCATEGORIZED}`)
  }
  return parts.join('. ')
}

/** The sections of the food choice: any food first, then the sub-types. */
export const foodChoices = (value) => [
  { sub: null, label: `Just ${categoryLabel(value)}`, icon: categoryInfo(value).icon },
  ...FOOD_SUBS.map(s => ({ sub: s.id, label: s.label, icon: s.icon })),
]

/** Where the payments of a deleted category can go. */
export const moveTargets = (value) => pickerCategories(isIncomeValue(value)).filter(c => c.value !== value)

/**
 * Group review items (data/review.listReview) by payee and proposed change, so one tap can choose
 * them together. Clear matches come first, then bigger groups. Nothing is selected here.
 */
export const groupReview = (items) => {
  const groups = new Map()
  for (const item of items) {
    const { proposed, current, confidence } = item
    const payee = item.row.merchant || ''
    const key = JSON.stringify([payee.trim().toLowerCase(), confidence, current.kind, current.category, proposed.kind, proposed.category, proposed.sub])
    if (!groups.has(key)) {
      groups.set(key, { key, title: payee, confidence, change: changeText(item), from: categoryWithSub(current.category, current.sub), items: [] })
    }
    groups.get(key).items.push(item)
  }
  return [...groups.values()].sort((a, b) =>
    (a.confidence === 'sure' ? 0 : 1) - (b.confidence === 'sure' ? 0 : 1) || b.items.length - a.items.length)
}

/** Select or unselect all of a group: selected only when every item already is. Returns a new Set. */
export const toggleGroup = (selected, group) => {
  const next = new Set(selected)
  const all = group.items.every(i => next.has(i.id))
  for (const i of group.items) {
    if (all) next.delete(i.id)
    else next.add(i.id)
  }
  return next
}

/**
 * What applying the chosen items does to all-time totals, in the home currency. Refunds of a
 * payment that becomes an investment are not worked out here.
 */
export const reviewEffect = (items) => {
  const effect = { count: items.length, spendingDown: 0, invested: 0, loan: 0, categoryChanges: 0 }
  for (const { row, current, proposed } of items) {
    if (proposed.category !== current.category || proposed.sub !== current.sub) effect.categoryChanges++
    if (isForeignCurrency(row) || proposed.kind === current.kind) continue
    const amount = countedAmount(row)
    if (isSpendingKind(current.kind) && !isSpendingKind(proposed.kind)) effect.spendingDown = roundMoney(effect.spendingDown + amount)
    if (proposed.kind === KIND.INVEST) effect.invested = roundMoney(effect.invested + amount)
    if (proposed.kind === KIND.LOAN) effect.loan = roundMoney(effect.loan + amount)
  }
  return effect
}

export const reviewEffectText = (effect) => {
  const lines = [effect.spendingDown > 0
    ? `Past spending goes down by about ${formatMoney(effect.spendingDown)}.`
    : 'Your spending total stays the same.']
  if (effect.invested > 0) lines.push(`${formatMoney(effect.invested)} will show as invested.`)
  if (effect.loan > 0) lines.push(`${formatMoney(effect.loan)} will show as loan payments, still inside spending.`)
  if (effect.categoryChanges > 0) {
    lines.push(`${effect.categoryChanges} ${effect.categoryChanges === 1 ? 'payment gets' : 'payments get'} a new category.`)
  }
  lines.push('You can undo this.')
  return lines.join('\n')
}

/** Insights lines for a period. Loan payments are already inside spending: never add them again. */
export const periodKindNotes = (txs, period) => {
  const loan = loanTotal(txs, period.start, period.end)
  const invested = investedTotal(txs, period.start, period.end)
  const notes = []
  if (loan > 0) notes.push({ key: 'loan', text: `Spending includes ${formatMoney(loan)} of loan and EMI payments.` })
  if (invested > 0) notes.push({ key: 'invested', text: `Invested ${formatMoney(invested)}. Not counted as spending.` })
  return notes
}

/** What a payment counts as, for the "What was this?" line. */
export const kindNow = (tx, linked = null) => {
  const kind = effectiveKind(tx, linked)
  return choice(kind, tx.type).label
}

export const PASS_ROW_NOTE = 'Outspend made this entry from a passing-through record. It follows that record, so it cannot be changed or deleted here.'

/** "100 profit, 900 your own money" for investment money coming back. */
export const gainText = (gain, original) => `${formatMoney(gain)} profit (income), ${formatMoney(original)} your own money.`

export const gainErrorText = (reason) => ({
  amount: 'Enter an amount of 0 or more.',
  too_big: 'The profit cannot be more than the payment.',
  passing: 'Part of this payment is passing through, so the profit cannot be that large. Open its record to change the link.',
  foreign: 'This payment is in another currency, so it is not in your totals.',
}[reason] || 'This payment cannot have a profit part.')
