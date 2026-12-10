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

/** Why these fields cannot be saved, in plain words, or null. */
export const assetProblem = ({ type, label, value }) => {
  if (!KEYS.has(type)) return 'Choose what kind of thing it is.'
  if (typeof label !== 'string' || !label.trim()) return 'Give it a short name.'
  if (label.trim().length > MAX_LABEL) return `Keep the name to ${MAX_LABEL} letters.`
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Type what it is worth.'
  if (value < 0) return 'A value cannot be below zero.'
  if (value > MAX_ASSET_VALUE) return 'That is more than the app can hold.'
  return null
}

/** What the user owns, in total. Rows that are not valid numbers count as nothing. */
export const totalAssets = (assets) =>
  Math.round(assets.reduce((sum, a) => sum + (Number.isFinite(a.value) && a.value > 0 ? a.value : 0), 0) * 100) / 100
