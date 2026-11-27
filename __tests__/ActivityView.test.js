import { setRegion } from '../src/regions'
import { palettes } from '../src/theme/tokens'
import { CATEGORIES, UNCATEGORIZED, CUSTOM_COLORS } from '../src/constants/categories'
import { DEFAULT_FILTERS } from '../src/services/LedgerFilter'
import { makePeriod } from '../src/services/Insights'
import { buildStory, comparePeriod } from '../src/services/Story'
import {
  categoryChartColor, periodStart, accountOptions, activeFilterChips, daySections, rowKind, rowSubtitle,
  comparisonText, leakText, storySlides, storyButtonLabel, spentHeading,
} from '../src/services/ActivityView'

setRegion('IN')

const at = (month, day, hour = 12) => new Date(2026, month, day, hour).getTime()
const NOW = at(10, 26)
let id = 0
const tx = (timestamp, amount, extra = {}) => ({ id: `t${++id}`, timestamp, amount, type: 'DEBIT', merchant: 'Shop', category: 'Shopping', source: 'MANUAL', is_deleted: false, ...extra })

test.each(['light', 'dark'])('every category and Uncategorized get different colors (%s)', (scheme) => {
  const names = [...CATEGORIES.map(c => c.name), UNCATEGORIZED]
  expect(names).toHaveLength(15)
  const colors = names.map(n => categoryChartColor(n, palettes[scheme].chart))
  expect(new Set([...colors, ...CUSTOM_COLORS.map(c => c[scheme])]).size).toBe(15 + CUSTOM_COLORS.length)
  expect(categoryChartColor('Unknown one', palettes[scheme].chart)).toBe(categoryChartColor(UNCATEGORIZED, palettes[scheme].chart))
})

test('period filter starts', () => {
  expect(periodStart('ALL', NOW)).toBe(0)
  expect(periodStart('MONTH', NOW)).toBe(at(10, 1, 0))
  expect(periodStart('WEEK', NOW)).toBe(at(10, 23, 0)) // Monday
  expect(periodStart('30D', NOW)).toBe(NOW - 30 * 86400000)
})

test('every active filter dimension gives one removable chip', () => {
  const accounts = accountOptions([{ id: 'a1', name: 'Bank' }], [{ id: 'c1', name: 'Blue' }])
  expect(activeFilterChips(DEFAULT_FILTERS, 'ALL', accounts)).toEqual([])
  const filters = { ...DEFAULT_FILTERS, query: 'x', type: 'DEBIT', from: 5, category: 'Transport', account: 'c1', tag: 'trip', show: 'TRANSFERS' }
  expect(activeFilterChips(filters, 'WEEK', accounts)).toEqual([
    { key: 'type', label: 'Expenses' }, { key: 'period', label: 'This week' }, { key: 'category', label: 'Transport' },
    { key: 'account', label: 'Blue (card)' }, { key: 'tag', label: '#trip' }, { key: 'show', label: 'Only transfers' },
  ])
  expect(activeFilterChips({ ...DEFAULT_FILTERS, account: 'gone' }, 'ALL', accounts)).toEqual([{ key: 'account', label: 'Account' }])
})

test('day totals use shares, net refunds, skip transfers and foreign money, and survive paging', () => {
  const rows = [
    tx(at(10, 26, 11), 100, { my_share: 40 }),
    tx(at(10, 26, 10), 500, { transfer: 'AUTO' }),
    tx(at(10, 26, 9), 7, { currency: 'USD' }),
    tx(at(10, 26, 8), 10, { type: 'REFUND' }),
    tx(at(10, 26, 7), 1000, { type: 'CREDIT' }),
    tx(at(10, 25), 20),
  ]
  expect(daySections(rows, 150, NOW).map(s => [s.title, s.total, s.data.length])).toEqual([['Today', 30, 5], ['Yesterday', 20, 1]])
  expect(daySections(rows, 1, NOW).map(s => [s.total, s.data.length])).toEqual([[30, 1]])
})

test('cash moves and transfers are labelled as not spending', () => {
  const cash = tx(NOW, 500, { transfer: 'AUTO', to_account_id: 'cash' })
  const transfer = tx(NOW, 500, { transfer: 'USER' })
  // "Not a transfer" on a withdrawal turns it back into spending.
  const spending = tx(NOW, 500, { to_account_id: 'cash' })
  expect([cash, transfer, spending].map(rowKind)).toEqual(['cash', 'transfer', 'normal'])
  expect(rowSubtitle(cash)).toBe('Cash to pocket, not spending, Manual')
  expect(rowSubtitle(transfer)).toBe('Transfer, not spending, Manual')
  expect(rowSubtitle(tx(NOW, 500, { my_share: 100 }))).toMatch(/^Shopping, Manual, your share .*100/)
})

test('change text compares the same days and says why it cannot compare', () => {
  const rows = [tx(at(8, 1), 10), tx(at(9, 5), 100), tx(at(9, 29), 900), tx(at(10, 5), 90)]
  const period = makePeriod('MONTH', NOW)
  expect(comparisonText(comparePeriod(rows, period, NOW), NOW)).toEqual({ tone: 'good', text: '10% less than this time in October' })
  expect(comparisonText(comparePeriod([tx(at(10, 5), 90)], period, NOW), NOW)).toEqual({ tone: 'mute', text: 'Not enough history to compare yet' })
  expect(spentHeading(period, NOW)).toBe('Spent in November')
  expect(spentHeading(makePeriod('WEEK', NOW), NOW)).toBe('Spent this week')
})

test('leak card text, hidden without a headline', () => {
  expect(leakText(null)).toBeNull()
  expect(leakText({ type: 'small_buys', count: 23, threshold: 200, total: 2180 }).body).toMatch(/^23 payments under .*200 added up to .*2,180\.$/)
  expect(leakText({ type: 'repeat_merchant', merchant: 'Cafe', count: 4, total: 900 }).title).toContain('Cafe')
  expect(leakText({ type: 'price_rise', merchant: 'Tunes', from: 100, to: 120, pct: 20 }).body).toContain('20% more')
})

test('story slides follow the cards and skip what has no data', () => {
  const period = makePeriod('MONTH', NOW)
  expect(storySlides(buildStory([], period, { now: NOW }), NOW)).toEqual([])
  // One unknown, uncategorised payment today: no category or merchant card, and no savings without income.
  const story = buildStory([tx(NOW, 50, { category: null, merchant: 'Unknown Vendor' })], period, { now: NOW })
  const slides = storySlides(story, NOW)
  expect(slides.map(s => s.type)).toEqual(story.cards.map(c => c.type))
  expect(slides.map(s => s.type)).toEqual(['total'])
  slides.forEach(s => expect(`${s.headline} ${s.figure} ${s.label} ${s.detail}`).not.toMatch(/undefined|NaN/))
  expect(storySlides({ ...story, cards: [{ type: 'mystery' }] }, NOW)).toEqual([])
  expect(storyButtonLabel(period, NOW)).toBe('Watch my November story')
})

test('a full period gives all five slides with complete wording', () => {
  const period = makePeriod('MONTH', NOW)
  const rows = [
    tx(at(9, 1), 100), tx(at(10, 2), 3000, { category: 'Housing', merchant: 'Landlord' }),
    tx(at(10, 3), 400, { category: 'Food & Dining', merchant: 'Cafe' }), tx(at(10, 4), 9000, { type: 'CREDIT' }),
  ]
  const slides = storySlides(buildStory(rows, period, { now: NOW }), NOW)
  expect(slides.map(s => s.type)).toEqual(['total', 'category', 'merchant', 'no_spend', 'savings'])
  expect(slides[1].headline).toBe('After housing, Food & Dining took the biggest bite.')
  slides.forEach(s => {
    expect(`${s.headline} ${s.figure} ${s.label}`).not.toMatch(/undefined|NaN|null/)
    expect(String(s.detail)).not.toMatch(/undefined|NaN/)
  })
})
