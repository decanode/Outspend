import { col, watch } from './util'
import { database } from '../db'
import { getSettings, updateSettings } from '../services/Settings'
import { trackedMatch } from '../services/RecurringView'
import { dismissKeys, rollForward } from '../services/SubscriptionDetector'
import { startOfDay } from '../services/DayMath'

/** Which group (EMI or SUB) the user put a tracked item or a suggestion in. Kept in settings. */
export const setPlanGroup = async (key, group) => {
  const { planGroups } = await getSettings()
  await updateSettings({ planGroups: { ...planGroups, [key]: group } })
}

export const dismissSuggestionKey = async (key) => {
  const { dismissedSubscriptions } = await getSettings()
  await updateSettings({ dismissedSubscriptions: [...dismissedSubscriptions, key] })
}

/** Undo "Not recurring": the suggestion is offered again. */
export const restoreSuggestion = async (suggestion) => {
  const { dismissedSubscriptions } = await getSettings()
  const keys = dismissKeys(suggestion)
  await updateSettings({ dismissedSubscriptions: dismissedSubscriptions.filter(k => !keys.includes(k)) })
}

/**
 * Track a suggestion or a marked payment, once: when an item already stands for it, nothing is
 * created, so it is never reserved or reminded twice. Returns { sub, created }.
 */
export const trackRecurring = async (item) => {
  const result = await database.write(async () => {
    const existing = trackedMatch(item, await col('subscriptions').query().fetch())
    if (existing) return { sub: existing, created: false }
    const sub = await col('subscriptions').create(s => {
      s.name = item.merchant.trim()
      s.merchant = item.merchant.trim()
      s.amount = item.amount
      s.billing_cycle = item.cycle
      s.next_billing_date = item.nextDate
      s.is_active = true
      s.detected_from_tx_id = item.txId || null
    })
    return { sub, created: true }
  })
  if (result.created) await setPlanGroup(result.sub.id, item.group)
  return result
}

export const observeSubscriptions = () => watch(col('subscriptions').query())
export const fetchSubscriptions = () => col('subscriptions').query().fetch()

export const createSubscription = ({ name, merchant, amount, billing_cycle, next_billing_date, detected_from_tx_id, trial_end }) =>
  database.write(() =>
    col('subscriptions').create(s => {
      s.name = name.trim()
      s.merchant = (merchant || name).trim()
      s.amount = amount
      s.billing_cycle = billing_cycle
      s.next_billing_date = next_billing_date
      s.is_active = true
      s.detected_from_tx_id = detected_from_tx_id || null
      s.trial_end = trial_end || null
    })
  )

/**
 * N20: "Mark cancelled" keeps the item as history. Being inactive stops its reminder and safe-to-spend
 * set-aside; keeping the row means the same charges are not suggested as new.
 */
export const cancelPlan = (sub, now = Date.now()) =>
  database.write(() => sub.update(s => { s.is_active = false; s.cancelled_at = now }))

/** Active again, whether it was paused or cancelled. The next date moves into the future. */
export const resumePlan = (sub, now = Date.now()) => database.write(() => sub.update(s => {
  s.is_active = true
  s.cancelled_at = null
  s.next_billing_date = rollForward(s.next_billing_date, s.billing_cycle, startOfDay(now) - 1)
}))

export const updateSubscription = (sub, patch) => database.write(() => sub.update(s => Object.assign(s, patch)))
export const deleteSubscription = (sub) => database.write(() => sub.destroyPermanently())
