// N23 set-up rules: the household budget, take-home pay and loan forms. All figures are made up.
import { BUDGET_LINES, budgetFromLines, budgetRows, incomeFrom, LOAN_TYPES, loanDraftFrom, liveOwed } from '../src/services/VoyageSetup'
import { OVERALL } from '../src/services/Budgets'
import { CATEGORY_NAMES } from '../src/constants/categories'
import { setRegion } from '../src/regions'

const DAY = 86400000
const MONTH = 30.4375 * DAY
const NOW = new Date(2026, 11, 10, 12, 0).getTime()

beforeAll(() => setRegion('IN'))

describe('household budget', () => {
  test('every line maps to a category the app already has', () => {
    expect(BUDGET_LINES.map(l => l.key)).toEqual(['rent', 'groceries', 'utilities', 'school', 'transport', 'medical', 'other'])
    for (const l of BUDGET_LINES) expect(CATEGORY_NAMES).toContain(l.category)
  })

  test('the lines add up to one number, live', () => {
    const r = budgetFromLines({ rent: '18,000', groceries: '7000', utilities: '2500', school: '4000', transport: '3000', medical: '1500', other: '4000' })
    expect(r.total).toBe(40000)
    expect(r.problem).toBeNull()
    expect(r.lines).toHaveLength(7)
    expect(budgetFromLines({ rent: '100.50', other: '0.25' }).total).toBe(100.75)
  })

  test('blank lines are zero and leave the total alone; an empty form is zero with no problem', () => {
    expect(budgetFromLines({ rent: '5000', groceries: '  ' }).total).toBe(5000)
    expect(budgetFromLines({}).total).toBe(0)
    expect(budgetFromLines(undefined).lines).toEqual([])
  })

  test('a line that is not a positive amount is a problem, never silently zero', () => {
    for (const bad of ['abc', '-500', '0']) {
      const r = budgetFromLines({ rent: '1000', groceries: bad })
      expect(r.problem).toMatch(/Groceries/)
      expect(r.total).toBe(1000)
    }
    expect(budgetFromLines({ rent: 'x', groceries: 'y' }).problem).toMatch(/Rent/) // the first one is named
  })

  test('what is saved: one overall budget, then a budget for each line', () => {
    const r = budgetFromLines({ rent: '18000', groceries: '7000' })
    expect(budgetRows(r.lines, r.total)).toEqual([
      { category: OVERALL, amount: 25000 },
      { category: 'Housing', amount: 18000 },
      { category: 'Food & Dining', amount: 7000 },
    ])
  })
})

describe('take-home pay', () => {
  test('a positive amount, or a plain reason', () => {
    expect(incomeFrom('85,000')).toEqual({ value: 85000, problem: null })
    expect(incomeFrom(' 85000.5 ').value).toBe(85000.5)
    expect(incomeFrom('').problem).toMatch(/Type your/)
    expect(incomeFrom(undefined).problem).toMatch(/Type your/)
    expect(incomeFrom('0').problem).toMatch(/above zero/)
    expect(incomeFrom('-5').problem).toMatch(/above zero/)
    expect(incomeFrom('lots').problem).toMatch(/above zero/)
  })
})

describe('loan form', () => {
  const ok = { type: 'home', name: '', emi: '28,500', rate: '8.75', lastEmi: NOW + 120 * MONTH, owed: '', borrowed: '' }

  test('credit cards are not a loan type here: their dues are counted from Banks and cards', () => {
    expect(LOAN_TYPES.map(t => t.key)).toEqual(['home', 'vehicle', 'personal', 'education', 'gold', 'other'])
  })

  test('a full form becomes loan fields; the name defaults to the loan type', () => {
    const { fields, problem } = loanDraftFrom(ok, NOW)
    expect(problem).toBeNull()
    expect(fields).toEqual({ lender: 'Home loan', emi_amount: 28500, interest_rate: 8.75, end_date: NOW + 120 * MONTH, owed_amount: null, owed_at: null, borrowed: null })
    expect(loanDraftFrom({ ...ok, name: '  City Finance ' }, NOW).fields.lender).toBe('City Finance')
  })

  test('only the type and the EMI are needed; the rest stays empty, nothing is guessed', () => {
    const { fields } = loanDraftFrom({ type: 'vehicle', emi: '3200' }, NOW)
    expect(fields).toEqual({ lender: 'Vehicle loan', emi_amount: 3200, interest_rate: null, end_date: null, owed_amount: null, owed_at: null, borrowed: null })
  })

  test('the lender figure is dated today so it can be told apart from an estimate', () => {
    const { fields } = loanDraftFrom({ ...ok, owed: '1,800,000', borrowed: '2,500,000' }, NOW)
    expect(fields).toMatchObject({ owed_amount: 1800000, owed_at: NOW, borrowed: 2500000 })
  })

  test('each mistake gets its own plain message', () => {
    const p = (extra) => loanDraftFrom({ ...ok, ...extra }, NOW).problem
    expect(p({ type: 'nope' })).toMatch(/kind of loan/)
    expect(p({ type: undefined })).toMatch(/kind of loan/)
    expect(p({ emi: '' })).toMatch(/monthly EMI/)
    expect(p({ emi: '0' })).toMatch(/monthly EMI/)
    expect(p({ rate: 'high' })).toMatch(/rate/)
    expect(p({ rate: '-1' })).toMatch(/rate/)
    expect(p({ rate: '61' })).toMatch(/rate/)
    expect(p({ owed: 'x' })).toMatch(/Still owed/)
    expect(p({ borrowed: '-3' })).toMatch(/Original/)
    expect(p({ owed: '500', borrowed: '400' })).toMatch(/cannot be more/)
    expect(p({ lastEmi: NOW - 3 * DAY })).toMatch(/passed/)
    expect(p({ lastEmi: 'soon' })).toMatch(/date again/)
    expect(p({ name: 'x'.repeat(41) })).toMatch(/40 letters/)
  })

  test('a comma rate works, zero is allowed, and the last day counts', () => {
    expect(loanDraftFrom({ ...ok, rate: '9,5' }, NOW).fields.interest_rate).toBe(9.5)
    expect(loanDraftFrom({ ...ok, rate: '0' }, NOW).fields.interest_rate).toBe(0)
    expect(loanDraftFrom({ ...ok, lastEmi: NOW - 1000 }, NOW).problem).toBeNull() // due today or just now still counts
  })

  test('while typing: the lender figure wins, else an estimate from EMI, months and rate', () => {
    const withFigure = loanDraftFrom({ ...ok, owed: '900000' }, NOW).fields
    expect(liveOwed(withFigure, NOW)).toEqual({ value: 900000, estimated: false, unknown: false })
    const guess = loanDraftFrom({ type: 'vehicle', emi: '3200', rate: '0', lastEmi: NOW + 12 * MONTH }, NOW).fields
    expect(liveOwed(guess, NOW)).toEqual({ value: 38400, estimated: true, unknown: false })
    const nothing = loanDraftFrom({ type: 'vehicle', emi: '3200' }, NOW).fields
    expect(liveOwed(nothing, NOW).unknown).toBe(true)
    expect(liveOwed(null, NOW)).toBeNull()
  })
})
