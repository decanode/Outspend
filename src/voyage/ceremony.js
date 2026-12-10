// Pure: turns the events of a VoyageState into scene ceremonies and gentle banners (docs/redesign/VOYAGE_SCENE.md, Phase 5).
import { TIER_NAMES } from '../services/Voyage'

const MAX_LOAN_CEREMONIES = 3

/** The calm line about a period that ran past the plan, or null. */
export const salvageText = (state) => (
  state && state.salvage ? 'Last period ran past the plan. You have a few days to dust off. Nothing is lost.' : null
)

const boatName = (tier, state) => TIER_NAMES[tier] || (state && state.tierName) || 'boat'

/**
 * Ordered ceremonies: loans closed first (at most 3), then one boat change, then a rollover banner.
 * previous: the summary saved after the last voyage (its loanIds say which hole each loan was).
 */
export const ceremonyPlan = (events, state, previous = null) => {
  const list = Array.isArray(events) ? events.filter(e => e && typeof e === 'object') : []
  const plan = []

  list.filter(e => e.type === 'loanClosed').slice(0, MAX_LOAN_CEREMONIES).forEach((e, i) => {
    const lender = typeof e.lender === 'string' ? e.lender.trim() : ''
    // The hole to seal is the loan's place among the holes drawn before (the saved summary lists them, biggest first).
    // The scene draws three, so a loan that was not one of them gets the banner only.
    const at = previous && Array.isArray(previous.loanIds) ? previous.loanIds.indexOf(e.loanId) : i
    plan.push({
      name: at >= 0 && at < 3 ? 'sealed' : null,
      leak: at,
      banner: {
        title: 'Loan paid off',
        body: `${lender || 'A loan'} is paid off. Mistri sealed the leak for good.`,
      },
      haptic: 'celebrate',
    })
  })

  const up = list.find(e => e.type === 'tierUp')
  const down = list.find(e => e.type === 'tierDown')
  const boat = up || down
  if (boat) {
    const name = boatName(boat.to, state)
    plan.push(up
      ? { name: 'launch', banner: { title: `New boat: ${name}`, body: `Your net worth has grown. Meet your ${name}.` }, haptic: 'celebrate' }
      : { name: 'dryDock', banner: { title: 'Time for a refit', body: `Your boat is in dry dock for a refit, and now it is a ${name}. It can sail up again.` }, haptic: 'soft' })
  }

  if (list.some(e => e.type === 'monthRollover')) {
    const salvage = salvageText(state)
    plan.push({
      name: null,
      banner: { title: 'A fresh start', body: ['Spending starts again from zero.', salvage].filter(Boolean).join(' ') },
      haptic: 'soft',
    })
  }
  return plan
}
