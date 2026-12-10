import { ceremonyPlan, salvageText } from '../src/voyage/ceremony'

const state = { tierName: 'Dhow', salvage: false }
const SHAMING = /\b(lost|dropped|fell|failed|bankrupt|broke)\b/i

describe('ceremonyPlan', () => {
  it('puts loans first, then the boat, then a rollover banner', () => {
    const plan = ceremonyPlan([
      { type: 'monthRollover' },
      { type: 'tierUp', from: 5, to: 6 },
      { type: 'loanClosed', loanId: 'a', lender: 'Home loan' },
    ], state)
    expect(plan.map(p => p.name)).toEqual(['sealed', 'launch', null])
    expect(plan[0].leak).toBe(0)
  })
  it('limits to three loans and one boat change', () => {
    const events = [1, 2, 3, 4, 5].map(i => ({ type: 'loanClosed', lender: `L${i}` }))
    events.push({ type: 'tierUp', from: 1, to: 2 }, { type: 'tierDown', from: 2, to: 1 })
    const plan = ceremonyPlan(events, state)
    expect(plan.filter(p => p.name === 'sealed')).toHaveLength(3)
    expect(plan.filter(p => p.name === 'launch' || p.name === 'dryDock')).toHaveLength(1)
  })
  it('uses the agreed wording', () => {
    const [a, b] = ceremonyPlan([{ type: 'loanClosed', lender: 'Car loan' }, { type: 'tierUp', from: 5, to: 6 }], state)
    expect(a.banner).toEqual({ title: 'Loan paid off', body: 'Car loan is paid off. Mistri sealed the leak for good.' })
    expect(a.haptic).toBe('celebrate')
    expect(b.banner).toEqual({ title: 'New boat: Dhow', body: 'Your net worth has grown. Meet your Dhow.' })
    const [none] = ceremonyPlan([{ type: 'loanClosed', lender: '' }], state)
    expect(none.banner.body).toBe('A loan is paid off. Mistri sealed the leak for good.')
    const [down] = ceremonyPlan([{ type: 'tierDown', from: 6, to: 5 }], state)
    expect(down).toMatchObject({ name: 'dryDock', haptic: 'soft', banner: { title: 'Time for a refit' } })
    expect(down.banner.body).toBe('Your boat is in dry dock for a refit, and now it is a Fishing trawler. It can sail up again.')
  })
  it('never shames', () => {
    const plan = ceremonyPlan([
      { type: 'loanClosed', lender: 'X' }, { type: 'tierDown', from: 4, to: 3 }, { type: 'monthRollover' },
    ], { tierName: 'Sail dinghy', salvage: false })
    for (const p of plan) expect(`${p.banner.title} ${p.banner.body}`).not.toMatch(SHAMING)
  })
  it('a rollover is a banner only, with the salvage sentence when there is one', () => {
    const [r] = ceremonyPlan([{ type: 'monthRollover' }], { salvage: false })
    expect(r).toMatchObject({ name: null, banner: { title: 'A fresh start', body: 'Spending starts again from zero.' } })
    const [s] = ceremonyPlan([{ type: 'monthRollover' }], { salvage: true })
    expect(s.banner.body).toBe(`Spending starts again from zero. ${salvageText({ salvage: true })}`)
  })
  it('copes with nothing', () => {
    expect(ceremonyPlan(undefined, null)).toEqual([])
    expect(ceremonyPlan([null, 5, {}], state)).toEqual([])
  })
})

describe('salvageText', () => {
  it('is calm, or null', () => {
    expect(salvageText({ salvage: true })).toBe('Last period ran past the plan. You have a few days to dust off. Nothing is lost.')
    expect(salvageText({ salvage: false })).toBeNull()
    expect(salvageText(null)).toBeNull()
  })
})

describe('which hole is sealed', () => {
  const closed = (loanId) => ({ type: 'loanClosed', loanId, lender: 'Example Lender' })

  it('is the closed loan\'s place among the holes drawn before', () => {
    const previous = { loanIds: ['big', 'mid', 'small'] }
    const plan = ceremonyPlan([closed('mid')], {}, previous)
    expect(plan[0]).toMatchObject({ name: 'sealed', leak: 1 })
  })

  it('is a banner only when the loan was not one of the three holes drawn', () => {
    const previous = { loanIds: ['a', 'b', 'c', 'd'] }
    expect(ceremonyPlan([closed('d')], {}, previous)[0]).toMatchObject({ name: null, leak: 3 })
    expect(ceremonyPlan([closed('unknown')], {}, previous)[0]).toMatchObject({ name: null, leak: -1 })
    expect(ceremonyPlan([closed('d')], {}, previous)[0].banner.title).toBe('Loan paid off')
  })

  it('counts from the order of the events when there is no earlier summary', () => {
    const plan = ceremonyPlan([closed('x'), closed('y')], {})
    expect(plan.map(p => p.leak)).toEqual([0, 1])
  })
})
