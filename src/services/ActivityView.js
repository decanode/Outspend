// Pure view logic for the Activity tab (list, Insights, story): filter choices and chips, day
// totals, row wording, category chart colors and the plain sentences built from N4/N5 data.

import { UNCATEGORIZED, allCategories, categoryInfo, categoryLabel, isKnownCategory } from '../constants/categories'
import { palettes } from '../theme/tokens'
import { isTransfer, formatMoney, monthBounds } from './Analytics'
import { KIND, effectiveKind, passedOf, countedAmount, gainOf, isCardBillReceipt } from './MoneyKind'
import { isCashMove } from './CashPocket'
import { periodLabel, isCurrentPeriod } from './Insights'
import { UNASSIGNED, DEFAULT_FILTERS, signedSpend } from './LedgerFilter'
import { isForeignCurrency, dateLocale } from '../regions'
import { dayLabel, startOfDay, SOURCE_LABELS } from '../utils/format'

/** Where the old 'Analytics' route leads: Activity > Insights, with All charts open when asked. */
export const insightsLinkParams = (params, token) =>
  ({ view: 'insights', token, charts: !!(params && params.charts) })

/** The link that should open All charts, until the user picks a view themselves (viewPickToken). */
export const chartsLinkToken = (params, viewPickToken) =>
  (params.charts && params.token && params.token !== viewPickToken ? params.token : null)

// Index into the theme's nine chart colors. Slot 5 is the grey one.
const CHART_SLOTS = {
  Housing: 0, 'Food & Dining': 1, Entertainment: 2, Transport: 3, Shopping: 4,
  [UNCATEGORIZED]: 5, 'Bills & Utilities': 6, Healthcare: 7, Other: 8,
}

/**
 * The chart color of a category. `palette` is theme colors.chart: it supplies the nine first colors
 * and says which theme is on. Later groups and the user's categories bring their own. Unknown names
 * use the grey.
 */
export const categoryChartColor = (name, palette) => {
  if (Object.prototype.hasOwnProperty.call(CHART_SLOTS, name)) return palette[CHART_SLOTS[name]]
  if (!isKnownCategory(name)) return palette[CHART_SLOTS[UNCATEGORIZED]]
  return categoryInfo(name)[palette[0] === palettes.dark.chart[0] ? 'dark' : 'light']
}

/** The sign and colour of a row's amount. Only money earned or given back is shown as money in. */
export const amountLook = (t) => {
  if (t.type === 'DEBIT') return { sign: '-', gain: false }
  if (isCardBillReceipt(t)) return { sign: '', gain: false }
  return { sign: '+', gain: rowKind(t) === 'normal' || gainOf(t) > 0 }
}

export const TYPE_OPTIONS = [
  { value: 'ALL', label: 'All types' }, { value: 'DEBIT', label: 'Expenses' },
  { value: 'CREDIT', label: 'Income' }, { value: 'REFUND', label: 'Refunds' },
]
export const PERIOD_OPTIONS = [
  { value: 'ALL', label: 'All time' }, { value: 'WEEK', label: 'This week' },
  { value: 'MONTH', label: 'This month' }, { value: '30D', label: 'Last 30 days' },
]
export const SHOW_OPTIONS = [
  { value: 'ALL', label: 'Everything' }, { value: 'NO_RECEIPT', label: 'Expenses without a receipt' },
  { value: 'HIDE_TRANSFERS', label: 'Hide transfers' }, { value: 'TRANSFERS', label: 'Only transfers' },
]

/** Start of a Period filter choice. Resolve it when the choice is made so the window stays put. */
export const periodStart = (key, now = Date.now()) => {
  const n = new Date(now)
  if (key === 'MONTH') return monthBounds(n.getFullYear(), n.getMonth()).start
  if (key === 'WEEK') return new Date(n.getFullYear(), n.getMonth(), n.getDate() - ((n.getDay() + 6) % 7)).getTime()
  return key === '30D' ? now - 30 * 86400000 : 0
}

export const accountOptions = (accounts, cards) => [
  { value: null, label: 'All accounts' },
  ...accounts.map(a => ({ value: a.id, label: a.name })),
  ...cards.map(c => ({ value: c.id, label: `${c.name} (card)` })),
  { value: UNASSIGNED, label: 'Not linked to an account' },
]

export const categoryOptions = (type = 'ALL') => {
  // Hidden ones too: old payments use them. Income shows income categories, spending its own.
  const spending = type === 'CREDIT' ? [] : allCategories().map(c => ({ value: c.value, label: c.label }))
  const earned = type === 'DEBIT' || type === 'REFUND' ? []
    : allCategories(true).map(c => ({ value: c.value, label: type === 'CREDIT' ? c.label : `${c.label} (income)` }))
  return [{ value: null, label: 'All categories' }, ...spending, ...earned, { value: UNCATEGORIZED, label: 'Uncategorised' }]
}

export const tagOptions = (tags) => [{ value: null, label: 'All tags' }, ...tags.map(t => ({ value: t, label: `#${t}` }))]

/**
 * One removable chip per active filter (search text is visible in its own box).
 * filters includes the effective account. Returns [{ key, label }], key = the filter's field.
 */
export const activeFilterChips = (filters, periodKey, accounts = []) => {
  const labelOf = (options, value, fallback) => (options.find(o => o.value === value) || { label: fallback }).label
  const chips = []
  const add = (key, label) => chips.push({ key, label })
  if (filters.type !== DEFAULT_FILTERS.type) add('type', labelOf(TYPE_OPTIONS, filters.type, filters.type))
  if (filters.from > 0) add('period', labelOf(PERIOD_OPTIONS, periodKey, 'Period'))
  if (filters.category) add('category', labelOf(categoryOptions(), filters.category, filters.category))
  if (filters.account) add('account', labelOf(accounts, filters.account, 'Account'))
  if (filters.tag) add('tag', `#${filters.tag}`)
  if (filters.show !== DEFAULT_FILTERS.show) add('show', labelOf(SHOW_OPTIONS, filters.show, filters.show))
  return chips
}

/** Day groups of the first `limit` rows. A day's total is net spending: no transfers, no foreign money. */
export const daySections = (txs, limit, now = Date.now()) => {
  const map = new Map()
  for (const t of txs.slice(0, limit)) {
    const key = startOfDay(t.timestamp)
    if (!map.has(key)) map.set(key, { key, title: dayLabel(t.timestamp, now), total: 0, data: [] })
    map.get(key).data.push(t)
  }
  // Totals cover the whole day, also when paging cuts a day in two.
  const byId = new Map(txs.map(t => [t.id, t]))
  for (const t of txs) {
    const s = map.get(startOfDay(t.timestamp))
    if (s && !isForeignCurrency(t)) s.total += signedSpend(t, byId.get(t.linked_transaction_id))
  }
  return [...map.values()]
}

/** How a list row looks: 'cash', 'transfer' (also investments: not spending, shown muted) or 'normal'. */
/** All of your part of this row is passing through (N10), so none of it counts. */
const allPassing = (t) => passedOf(t) > 0 && !(countedAmount(t) > 0)

const NOT_COUNTED = [KIND.INVEST, KIND.LOAN_IN]
export const rowKind = (t) => (isCashMove(t) ? 'cash' : allPassing(t) || isTransfer(t) || NOT_COUNTED.includes(effectiveKind(t)) ? 'transfer' : 'normal')

export const rowSubtitle = (t) => {
  const kind = rowKind(t)
  let away = effectiveKind(t) === KIND.INVEST ? 'Investment, not spending' : 'Transfer, not spending'
  if (effectiveKind(t) === KIND.LOAN_IN) away = 'Loan received, not income'
  if (isCardBillReceipt(t)) away = 'Card bill paid, not income or spending'
  if (gainOf(t) > 0) away = `Investment, ${formatMoney(gainOf(t))} profit counted as income`
  if (allPassing(t)) away = 'Passing through, not counted'
  const parts = [kind === 'cash' ? 'Cash to pocket, not spending' : kind === 'transfer' ? away : t.category ? categoryLabel(t.category) : UNCATEGORIZED]
  // What else the row is: loan payments are inside spending, income is not spending.
  const counted = kind === 'normal' ? effectiveKind(t) : null
  if (counted === KIND.LOAN) parts.push('Loan payment')
  if (counted === KIND.INCOME) parts.push('Income, not spending')
  parts.push(SOURCE_LABELS[t.source] || t.source)
  if (passedOf(t) && !allPassing(t)) parts.push(`${formatMoney(passedOf(t))} passing through`)
  if (t.my_share !== null && t.my_share !== undefined) parts.push(`your share ${formatMoney(t.my_share)}`)
  return parts.filter(Boolean).join(', ')
}

/** "November" (with the year when it is not this one), "this week", "this pay cycle". */
export const periodName = (period, now = Date.now()) => {
  const current = isCurrentPeriod(period, now)
  if (period.mode === 'WEEK') return current ? 'this week' : `the week of ${periodLabel(period)}`
  if (period.mode === 'CYCLE') return current ? 'this pay cycle' : `the pay cycle ${periodLabel(period)}`
  const start = new Date(period.start)
  const sameYear = start.getFullYear() === new Date(now).getFullYear()
  return start.toLocaleDateString(dateLocale(), sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' })
}

export const spentHeading = (period, now = Date.now()) => {
  const needsIn = period.mode === 'MONTH' || !isCurrentPeriod(period, now)
  return `Spent ${needsIn ? 'in ' : ''}${periodName(period, now)}`
}

const earlierName = (previous, now) => {
  if (previous.mode === 'MONTH') return periodName(previous, now)
  return previous.mode === 'CYCLE' ? 'the last pay cycle' : 'the week before'
}

/** result: comparePeriod(). Returns { text, tone: 'good' | 'alert' | 'mute' }. */
export const comparisonText = (result, now = Date.now()) => {
  if (!result.comparison) {
    return { tone: 'mute', text: result.reason === 'partial_history' ? 'Not enough history to compare yet' : 'Nothing spent in the period before' }
  }
  const earlier = earlierName(result.previousPeriod, now)
  const than = result.comparison === 'same_days' ? `this time in ${earlier}` : earlier
  if (result.deltaPct === 0) return { tone: 'mute', text: `About the same as ${than}` }
  const less = result.delta < 0
  return { tone: less ? 'good' : 'alert', text: `${Math.abs(result.deltaPct)}% ${less ? 'less' : 'more'} than ${than}` }
}

/** headline: findLeaks().headline. Returns { title, body } or null. */
export const leakText = (headline) => {
  if (!headline) return null
  if (headline.type === 'price_rise') {
    return { title: `${headline.merchant} costs more now`, body: `The price went from ${formatMoney(headline.from)} to ${formatMoney(headline.to)}, ${headline.pct}% more.` }
  }
  if (headline.type === 'small_buys') {
    return { title: 'Small buys are leaking', body: `${headline.count} payments under ${formatMoney(headline.threshold)} added up to ${formatMoney(headline.total)}.` }
  }
  if (headline.type === 'repeat_merchant') {
    return { title: `You keep going back to ${headline.merchant}`, body: `${headline.count} payments added up to ${formatMoney(headline.total)}.` }
  }
  return null
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const slideFor = (card, story, now) => {
  const soFar = story.inProgress ? ' so far' : ''
  switch (card.type) {
    case 'total': {
      const compared = card.comparison ? `${comparisonText(card, now).text}.` : null
      const partial = story.partialPeriod ? 'Capture started partway through, so this is not the whole period.' : null
      const name = periodName(story.period, now)
      return {
        headline: `Here is what you spent${soFar}.`, figure: formatMoney(card.total),
        label: name.startsWith('this ') ? name : `in ${name}`,
        detail: [compared, partial].filter(Boolean).join(' ') || null,
      }
    }
    case 'category': {
      const spent = categoryLabel(card.name)
      return {
        headline: card.after ? `After ${categoryLabel(card.after).toLowerCase()}, ${spent} took the biggest bite.` : `${spent} took the biggest bite.`,
        figure: formatMoney(card.amount), label: `on ${spent}`, detail: `That is ${card.sharePct}% of your spending.`,
      }
    }
    case 'merchant':
      return { headline: `Your top spot was ${card.name}.`, figure: formatMoney(card.amount), label: `at ${card.name}`, detail: `${plural(card.count, 'payment')}.` }
    case 'no_spend':
      return {
        headline: `You had ${plural(card.noSpendDays, 'no-spend day')}.`, figure: String(card.noSpendDays), label: `of ${plural(card.countedDays, 'day')}`,
        detail: card.bestStreak > 1 ? `Your best run was ${card.bestStreak} days in a row.` : null,
      }
    case 'best_day':
      return {
        headline: 'Your lightest day.', figure: formatMoney(card.amount),
        label: new Date(card.date).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' }),
        detail: `The lowest of ${card.countedDays} finished days.`,
      }
    case 'savings':
      return {
        headline: `You kept some money${soFar}.`, figure: formatMoney(card.saved), label: `saved${soFar}`,
        detail: `${formatMoney(card.income)} came in and ${formatMoney(card.spent)} went out. That is ${card.savedPct}% kept.`,
      }
    default:
      return null
  }
}

/** story: buildStory(). One slide per card that has wording; missing data means no slide. */
export const storySlides = (story, now = Date.now()) =>
  story.cards.map(card => {
    const slide = slideFor(card, story, now)
    return slide && { type: card.type, ...slide }
  }).filter(Boolean)

export const storyButtonLabel = (period, now = Date.now()) => {
  if (period.mode === 'MONTH') return `Watch my ${periodName(period, now)} story`
  return `Watch my ${period.mode === 'WEEK' ? 'week' : 'pay cycle'} story`
}

export const storyTitle = (period, now = Date.now()) => {
  if (period.mode === 'MONTH') return `Your ${periodName(period, now)}`
  return period.mode === 'WEEK' ? 'Your week' : 'Your pay cycle'
}
