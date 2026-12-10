// N23 Voyage: what the user owns beyond the bank accounts and cash the app already tracks. Pure.
// Savings balances and cash count towards net worth too, but their value is the account balance kept in
// Banks and cards, so they are not rows here: storing them again would count the same money twice.
// A value is whatever the user types; nothing is looked up.

export const ASSET_TYPES = [
  { key: 'fd_rd', label: 'Fixed or recurring deposit', hint: 'What it is worth today' },
  { key: 'mutual_funds', label: 'Mutual funds', hint: 'Current value of all your funds' },
  { key: 'stocks', label: 'Shares', hint: 'Current value of your holdings' },
  { key: 'gold', label: 'Gold', hint: 'Jewellery, coins or bars, at today\'s price' },
  { key: 'ppf_epf_nps', label: 'Provident fund or pension', hint: 'PPF, EPF or NPS balance' },
  { key: 'real_estate', label: 'Home or land', hint: 'What it would sell for, so a home loan is not a loss' },
  { key: 'vehicle', label: 'Vehicle', hint: 'What it would sell for today' },
  { key: 'other', label: 'Something else', hint: 'Anything of value' },
]

const KEYS = new Set(ASSET_TYPES.map(t => t.key))
export const MAX_ASSET_VALUE = 1e12
export const MAX_LABEL = 40

export const assetTypeLabel = (key) => (ASSET_TYPES.find(t => t.key === key) || ASSET_TYPES[ASSET_TYPES.length - 1]).label

// Things that can be topped up every month (a SIP, an RD, a provident fund or pension), and those that earn a set rate.
const MONTHLY_TYPES = new Set(['fd_rd', 'mutual_funds', 'stocks', 'ppf_epf_nps', 'other'])
const RATE_TYPES = new Set(['fd_rd', 'ppf_epf_nps'])
export const hasMonthly = (type) => MONTHLY_TYPES.has(type)
export const hasRate = (type) => RATE_TYPES.has(type)

const MAX_MONTHS = 600 // fifty years: a safety stop, never reached in practice
const MAX_MONTHLY = 1e9
const isNum = (n) => typeof n === 'number' && Number.isFinite(n)

/** Why these fields cannot be saved, in plain words, or null. monthly, day and rate are optional. */
export const assetProblem = ({ type, label, value, monthly_amount: monthly = null, day_of_month: day = null, rate = null }) => {
  if (!KEYS.has(type)) return 'Choose what kind of thing it is.'
  if (typeof label !== 'string' || !label.trim()) return 'Give it a short name.'
  if (label.trim().length > MAX_LABEL) return `Keep the name to ${MAX_LABEL} letters.`
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Type what it is worth.'
  if (value < 0) return 'A value cannot be below zero.'
  if (value > MAX_ASSET_VALUE) return 'That is more than the app can hold.'
  if (monthly !== null && monthly !== undefined) {
    if (!isNum(monthly) || monthly < 0 || monthly > MAX_MONTHLY) return 'Type what is added each month, or leave it empty.'
    if (monthly > 0 && !(Number.isInteger(day) && day >= 1 && day <= 31)) return 'Choose the day of the month it is added, from 1 to 31.'
  }
  if (rate !== null && rate !== undefined && (!isNum(rate) || rate < 0 || rate > 100)) return 'The yearly rate must be between 0 and 100 percent.'
  return null
}

const daysIn = (year, month) => new Date(year, month + 1, 0).getDate()
const dueAt = (year, month, day) => new Date(year, month, Math.min(day, daysIn(year, month))).getTime()

/** How many monthly dates fall after `from` up to and including `to`. A short month uses its last day. */
export const dueCount = (from, to, day) => {
  if (!isNum(from) || !isNum(to) || to <= from || !(day >= 1)) return 0
  const start = new Date(from)
  let year = start.getFullYear(), month = start.getMonth(), n = 0
  for (let i = 0; i < MAX_MONTHS + 2; i++) {
    const at = dueAt(year, month, day)
    if (at > to) break
    if (at > from) n++
    month++
    if (month > 11) { month = 0; year++ }
  }
  return Math.min(n, MAX_MONTHS)
}

/**
 * What a thing is worth now. Without a monthly amount that is simply the value typed. With one, each monthly date since
 * the value was typed adds the amount, and a yearly rate (if any) grows the balance by a twelfth of it each month.
 * It is an estimate: a SIP's market return is not known, so only what was put in (and any rate typed) is counted.
 * Returns { value, added, months, estimated }.
 */
export const currentValue = (asset, now = Date.now()) => {
  const typed = isNum(asset && asset.value) && asset.value > 0 ? asset.value : 0
  const monthly = isNum(asset && asset.monthly_amount) && asset.monthly_amount > 0 ? asset.monthly_amount : 0
  const from = isNum(asset && asset.value_as_of) ? asset.value_as_of : isNum(asset && asset.updated_at) ? asset.updated_at : null
  const months = monthly && from !== null ? dueCount(from, now, asset.day_of_month) : 0
  if (!months) return { value: Math.round(typed * 100) / 100, added: 0, months: 0, estimated: false }
  const growth = isNum(asset.rate) && asset.rate > 0 ? asset.rate / 1200 : 0
  let value = typed
  for (let i = 0; i < months; i++) value = value * (1 + growth) + monthly
  value = Math.round(value * 100) / 100
  return { value, added: Math.round((value - typed) * 100) / 100, months, estimated: true }
}

/** What the user owns, in total, as of `now`. Rows that are not valid numbers count as nothing. */
export const totalAssets = (assets, now = Date.now()) =>
  Math.round(assets.reduce((sum, a) => sum + currentValue(a, now).value, 0) * 100) / 100
