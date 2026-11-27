// Spending categories (DESIGN.md N12) and income categories (N15). One table holds both.
//
// `transactions.category`, `budgets.category` and `merchant_rules.category` hold a category VALUE.
// For a built-in group the value is its name below (the eight old names are unchanged, so old and
// new rows, budgets and rules match without rewriting anything). For a category the user added, the
// value is the name it was created with; renaming changes only the label. A food sub-type is kept
// apart in `category_sub`, so budgets and filters on food include it.

/** Group ids. Fixed by DESIGN.md N12: other modules (the India merchant list) return these. */
export const CATEGORY_ID = Object.freeze({
  FOOD: 'food', HOME: 'home', BILLS: 'bills', TRANSPORT: 'transport', SHOPPING: 'shopping',
  HEALTH: 'health', FUN: 'fun', TRAVEL: 'travel', FAMILY: 'family', FEES: 'fees', CARE: 'care',
  GIFTS: 'gifts', PETS: 'pets', OTHER: 'other',
})

/** Income category ids (DESIGN.md N15). */
export const INCOME_ID = Object.freeze({
  SALARY: 'salary', BUSINESS: 'business', PROFIT: 'profit', FREELANCE: 'freelance',
  INTEREST: 'interest', RENT: 'rent_received', OTHER: 'other_income',
})

/**
 * Every income value starts with this, built-in or added by the user, so it can never be mistaken
 * for a spending category (one the user once named "Salary" included).
 */
export const INCOME_PREFIX = 'income:'
export const isIncomeValue = (value) => typeof value === 'string' && value.startsWith(INCOME_PREFIX)
export const SALARY_CATEGORY = `${INCOME_PREFIX}salary`
export const PROFIT_CATEGORY = `${INCOME_PREFIX}profit`

/** Food sub-type ids. */
export const FOOD_SUB = Object.freeze({ DELIVERY: 'delivery', DINING: 'dining', GROCERIES: 'groceries' })

// `color` is the one-color value older screens use; `light` / `dark` are the chart colors per theme.
const group = (id, name, icon, light, dark, color = light) => ({ id, name, icon, color, light, dark })

export const CATEGORIES = [
  group('home', 'Housing', 'home', '#3D32C8', '#B0A8FF', '#3b82f6'),
  group('food', 'Food & Dining', 'restaurant', '#C77700', '#FFC252', '#10b981'),
  group('transport', 'Transport', 'car', '#00897B', '#5EE0CC', '#f59e0b'),
  group('fun', 'Entertainment', 'film', '#B8155A', '#FF8FBA', '#ef476f'),
  group('shopping', 'Shopping', 'bag', '#1769AA', '#7FC4FF', '#8b5cf6'),
  group('bills', 'Bills & Utilities', 'flash', '#8E3FB0', '#D9A0F0', '#06b6d4'),
  group('health', 'Healthcare', 'medkit', '#5B7A00', '#BCDB6A', '#ec4899'),
  group('travel', 'Travel', 'airplane', '#0094C2', '#4FE3FF'),
  group('family', 'Family & Education', 'school', '#C4361C', '#FF8A73'),
  group('fees', 'Fees & Taxes', 'receipt', '#3F5468', '#B9CEE0'),
  group('care', 'Personal Care', 'cut', '#E0559C', '#FFC4E4'),
  group('gifts', 'Gifts & Donations', 'gift', '#2E7D32', '#7FE08A'),
  group('pets', 'Pets', 'paw', '#8A7400', '#EBD94C'),
  group('other', 'Other', 'ellipsis-horizontal', '#9A5B34', '#DDAA85', '#94a3b8'),
]

const income = (id, label, icon, light, dark) =>
  ({ id, name: `${INCOME_PREFIX}${id}`, label, icon, color: light, light, dark })

export const INCOME_CATEGORIES = [
  income(INCOME_ID.SALARY, 'Salary', 'briefcase', '#2E7D32', '#7FE08A'),
  income(INCOME_ID.BUSINESS, 'Business revenue', 'storefront', '#3D32C8', '#B0A8FF'),
  income(INCOME_ID.PROFIT, 'Profit', 'trending-up', '#C77700', '#FFC252'),
  income(INCOME_ID.FREELANCE, 'Freelance and fees', 'laptop', '#00897B', '#5EE0CC'),
  income(INCOME_ID.INTEREST, 'Interest and dividends', 'cash', '#1769AA', '#7FC4FF'),
  income(INCOME_ID.RENT, 'Rent received', 'key', '#8E3FB0', '#D9A0F0'),
  income(INCOME_ID.OTHER, 'Gifts and other income', 'gift', '#9A5B34', '#DDAA85'),
]

export const FOOD_SUBS = [
  { id: FOOD_SUB.DELIVERY, label: 'Food delivery', icon: 'bicycle' },
  { id: FOOD_SUB.DINING, label: 'Dining out', icon: 'wine' },
  { id: FOOD_SUB.GROCERIES, label: 'Groceries', icon: 'basket' },
]

export const UNCATEGORIZED = 'Uncategorized'
/** How income without an income category is named in income breakdowns. */
export const NO_INCOME_CATEGORY = 'No income category'
export const UNCATEGORIZED_COLORS = { light: '#77748F', dark: '#8D8AB5' }

/** Colors a category the user adds can take (`color_slot` is the index). */
export const CUSTOM_COLORS = [
  { light: '#6D4C41', dark: '#C9A99A' }, { light: '#D84315', dark: '#FFAB76' },
  { light: '#5C6BC0', dark: '#98B0FF' }, { light: '#00695C', dark: '#2FBFA5' },
  { light: '#AD1457', dark: '#E86A9E' }, { light: '#827717', dark: '#C6C95C' },
  { light: '#4527A0', dark: '#9B7BEA' }, { light: '#546E7A', dark: '#7D9AA8' },
]
export const CUSTOM_ICONS = ['pricetag', 'star', 'heart', 'briefcase', 'book', 'fitness', 'leaf', 'construct']

/** The built-in names, in order. Categories the user added are in allCategories(). */
export const CATEGORY_NAMES = CATEGORIES.map(c => c.name)

const BUILT_IN = [...CATEGORIES, ...INCOME_CATEGORIES]
const byName = new Map(BUILT_IN.map(c => [c.name, c]))
const byId = new Map(BUILT_IN.map(c => [c.id, c]))

// The user's own categories and changes to built-ins (rows of the `categories` table).
let defs = new Map()
export const setCategoryDefs = (rows = []) => {
  defs = new Map(rows.map(r => [r.value, {
    value: r.value, name: r.name, color_slot: r.color_slot, icon: r.icon,
    is_custom: !!r.is_custom, is_hidden: !!r.is_hidden, created_at: r.created_at || 0,
  }]))
}

const builtIn = (value) => byName.get(value) || byId.get(value) || null

const plainName = (value) => (isIncomeValue(value) ? value.slice(INCOME_PREFIX.length) : value)

/** { value, id, label, icon, light, dark, isCustom, hidden, isIncome }. Unknown values show as written, in grey. */
export const categoryInfo = (value) => {
  const base = builtIn(value)
  const key = base ? base.name : value
  const def = defs.get(key)
  const hidden = !!(def && def.is_hidden)
  const label = (def && def.name) || (base && base.label) || plainName(key) || UNCATEGORIZED
  const isIncome = isIncomeValue(key)
  if (base) return { value: key, id: base.id, label, icon: base.icon, light: base.light, dark: base.dark, isCustom: false, hidden, isIncome }
  const custom = def && def.is_custom
  const colors = custom ? CUSTOM_COLORS[(def.color_slot || 0) % CUSTOM_COLORS.length] : UNCATEGORIZED_COLORS
  return {
    value: key || UNCATEGORIZED, id: custom ? key : null, label,
    icon: (custom && def.icon) || (custom ? CUSTOM_ICONS[0] : 'help'),
    light: colors.light, dark: colors.dark, isCustom: !!custom, hidden, isIncome,
  }
}

export const categoryLabel = (value) => categoryInfo(value).label

/** Group id of a stored value (old names included); the value itself for a user's category; else null. */
export const categoryId = (value) => categoryInfo(value).id

/** The value to store for a group id or food sub-type id. null for an unknown id. */
export const categoryValue = (id) => {
  if (Object.values(FOOD_SUB).includes(id)) return byId.get(CATEGORY_ID.FOOD).name
  if (byId.has(id)) return byId.get(id).name
  return defs.has(id) && defs.get(id).is_custom ? id : null
}

/** A sub-type counts only while the category is food, so an old value left behind is harmless. */
export const subOf = (category, sub) =>
  categoryId(category) === CATEGORY_ID.FOOD && FOOD_SUBS.some(s => s.id === sub) ? sub : null

/**
 * Every category of one side, hidden ones included: built-ins first, then the user's, oldest first.
 * Spending by default; pass true for the income categories. The two sides are never mixed.
 */
export const allCategories = (forIncome = false) => [
  ...(forIncome ? INCOME_CATEGORIES : CATEGORIES).map(c => categoryInfo(c.name)),
  ...[...defs.values()].filter(d => d.is_custom && !byName.has(d.value) && isIncomeValue(d.value) === !!forIncome)
    .sort((a, b) => a.created_at - b.created_at).map(d => categoryInfo(d.value)),
]

/** What pickers offer: everything not hidden, on one side. */
export const pickerCategories = (forIncome = false) => allCategories(forIncome).filter(c => !c.hidden)

/** The catch-all of each side stays: it cannot be hidden. */
export const isCatchAll = (value) => [CATEGORY_ID.OTHER, INCOME_ID.OTHER].includes(categoryInfo(value).id)

export const isKnownCategory = (value) => !!builtIn(value) || !!(defs.get(value) || {}).is_custom

export const MAX_CATEGORY_NAME = 24

/**
 * Why a name cannot be used (a sentence), or null. `self` is the value being renamed. Names must be
 * different within one side only: spending and income lists are never shown together as choices.
 */
export const categoryNameError = (name, self = null, forIncome = isIncomeValue(self)) => {
  const n = (name || '').trim().toLowerCase()
  if (!n) return 'Enter a name.'
  if (n.length > MAX_CATEGORY_NAME) return `Use at most ${MAX_CATEGORY_NAME} characters.`
  if (n.startsWith(INCOME_PREFIX)) return 'That name cannot be used.'
  const taken = [UNCATEGORIZED, 'Uncategorised', 'ALL']
  for (const c of forIncome ? INCOME_CATEGORIES : CATEGORIES) if (c.name !== self) taken.push(forIncome ? c.label : c.name, c.id)
  for (const c of allCategories(forIncome)) if (c.value !== self) taken.push(plainName(c.value), c.label)
  return taken.some(t => t.toLowerCase() === n) ? 'That name is already used.' : null
}

export const categoryColor = (name) => {
  const base = builtIn(name)
  if (base) return base.color
  const info = categoryInfo(name)
  return info.isCustom ? info.light : '#64748b'
}

// Merchant keywords that mean the same thing everywhere. Country-specific merchants live in the
// region's SMS profile (src/regions/profiles.js). Lowercase keyword -> category.
export const KEYWORD_CATEGORIES = [
  ['mcdonald', 'Food & Dining'], ['starbucks', 'Food & Dining'], ['restaurant', 'Food & Dining'], ['cafe', 'Food & Dining'],
  ['uber', 'Transport'], ['metro', 'Transport'], ['petrol', 'Transport'], ['fuel', 'Transport'],
  ['netflix', 'Entertainment'], ['spotify', 'Entertainment'], ['primevideo', 'Entertainment'], ['youtube', 'Entertainment'],
  ['amazon', 'Shopping'],
  ['electricity', 'Bills & Utilities'], ['broadband', 'Bills & Utilities'], ['recharge', 'Bills & Utilities'], ['gas', 'Bills & Utilities'],
  ['pharmacy', 'Healthcare'], ['hospital', 'Healthcare'],
  ['rent', 'Housing'], ['maintenance', 'Housing'],
]
