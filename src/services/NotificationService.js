import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { fetchSubscriptions, updateSubscription } from '../data/subscriptions'
import { fetchLiveTransactions, fetchTransactionsBetween } from '../data/transactions'
import { col, toPlain } from '../data/util'
import { rollForward } from './SubscriptionDetector'
import { fetchBudgets } from '../data/budgets'
import { budgetStatus } from './Budgets'
import { currentBudgetPeriod, fetchCreditHistory } from '../data/payCycle'
import { salaryAnchors, salaryMissingThisMonth } from './PayCycle'
import { cardSpend, cycleStart, utilisation, utilisationLevel, formatMoney, aggregateSpend } from './Analytics'
import { getSettings, updateSettings } from './Settings'
import { nameTransactionById } from '../data/naming'
import { fetchPassSummaries } from '../data/pass'
import { passReminders, REMINDER_PREFIX } from './PassThrough'
import { planReminders, PLAN_REMINDER_PREFIXES } from './PlanState'
import { fetchLoans } from '../data/loans'
import { categoryLabel } from '../constants/categories'

const CHANNEL_ID = 'reminders'
const REMINDER_LEAD_DAYS = 3
const REMINDER_HOUR = 9

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

// No ':' or '-' in category ids (expo-notifications limitation).
const NEEDS_NAME_CATEGORY = 'needsvendor'
const NAME_ACTION = 'NAME'

/** Channel + the "who was this to?" reply action. Idempotent; also called from the SMS task. */
export const ensureNotificationSetup = async () => {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Reminders & alerts',
      importance: Notifications.AndroidImportance.HIGH,
    })
  }
  await Notifications.setNotificationCategoryAsync(NEEDS_NAME_CATEGORY, [
    {
      identifier: NAME_ACTION,
      buttonTitle: 'Name it',
      textInput: { submitButtonTitle: 'Save', placeholder: 'Who was this to?' },
      // The reply is delivered to JS, which needs the app process; opening it is the reliable way.
      options: { opensAppToForeground: true },
    },
  ])
}

/** Create the Android channel, then ask for permission. Returns whether it was granted. */
export const initNotifications = async () => {
  await ensureNotificationSetup()
  const current = await Notifications.getPermissionsAsync()
  if (current.granted) return true
  const req = await Notifications.requestPermissionsAsync()
  return !!req.granted
}

export const reminderDate = (nextBillingDate) => {
  const d = new Date(nextBillingDate)
  d.setDate(d.getDate() - REMINDER_LEAD_DAYS)
  d.setHours(REMINDER_HOUR, 0, 0, 0)
  return d
}

const cancelById = async (id) => {
  if (!id) return
  try { await Notifications.cancelScheduledNotificationAsync(id) } catch { /* already gone */ }
}

/** For "Delete all data": drop everything still scheduled. Never throws, so it cannot stop the wipe. */
export const cancelAllReminders = async () => {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync()
  } catch (e) {
    console.error('Could not cancel scheduled notifications', e)
  }
}

/** (Re)schedule the 3-day renewal reminder for one subscription. Safe to call repeatedly. */
export const scheduleSubscriptionReminder = async (sub) => {
  await cancelById(sub.notification_id)
  if (!sub.is_active) {
    if (sub.notification_id) await updateSubscription(sub, { notification_id: null })
    return null
  }
  const when = reminderDate(sub.next_billing_date)
  if (when.getTime() <= Date.now()) {
    if (sub.notification_id) await updateSubscription(sub, { notification_id: null })
    return null
  }
  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Subscription renewal alert',
      body: `Your ${sub.name} subscription of ${formatMoney(sub.amount)} renews in ${REMINDER_LEAD_DAYS} days.`,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: when,
      channelId: CHANNEL_ID,
    },
  })
  await updateSubscription(sub, { notification_id: id })
  return id
}

export const cancelSubscriptionReminder = (sub) => cancelById(sub.notification_id)

/** Warn once per cycle per threshold when a credit card nears its limit. */
export const checkCardLimits = async () => {
  const [cards, txs, settings] = await Promise.all([
    col('credit_cards').query().fetch(),
    fetchLiveTransactions(),
    getSettings(),
  ])
  const alerts = { ...settings.cardAlerts }
  let changed = false
  for (const model of cards) {
    const card = toPlain(model)
    if (!(card.limit > 0)) continue
    const ratio = utilisation(cardSpend(card, txs), card.limit)
    const level = utilisationLevel(ratio)
    const cycle = cycleStart(card.billing_day)
    const seen = alerts[card.id]
    const alreadyNotified = seen && seen.cycle === cycle && (seen.level === level || seen.level === 'critical')
    if (level === 'ok' || alreadyNotified) continue
    await Notifications.scheduleNotificationAsync({
      content: {
        title: level === 'critical' ? 'Credit limit almost reached' : 'Credit limit warning',
        body: `${card.name} is at ${Math.round(ratio * 100)}% of its ${formatMoney(card.limit)} limit.`,
      },
      trigger: null,
    })
    alerts[card.id] = { cycle, level }
    changed = true
  }
  if (changed) await updateSettings({ cardAlerts: alerts })
}

/**
 * Early in the month, if the confirmed salary has not arrived, ask once whether it is late.
 * Tapping the notification opens an income entry pre-filled with the salary source.
 */
export const checkSalaryArrived = async () => {
  const settings = await getSettings()
  if (!settings.salarySource) return
  const now = new Date()
  const monthKey = `${now.getFullYear()}-${now.getMonth() + 1}`
  if (settings.salaryNudgedMonth === monthKey) return
  const anchors = salaryAnchors(await fetchCreditHistory(), settings.salarySource)
  if (!salaryMissingThisMonth(anchors)) return
  const sent = await notifyAlert(
    'Has your salary arrived?',
    `We have not seen a credit from ${settings.salarySource.merchant} yet. Tap to add it.`,
    { salaryMissing: true, merchant: settings.salarySource.merchant }
  )
  if (sent) await updateSettings({ salaryNudgedMonth: monthKey })
}

/**
 * Make the passing-through reminders match the records: one per unsettled side with a date ahead.
 * Settled, deleted and changed ones are cancelled. Safe to call repeatedly.
 */
export const refreshPassReminders = async () => {
  const wanted = passReminders(await fetchPassSummaries())
  for (const old of await Notifications.getAllScheduledNotificationsAsync()) {
    if (old.identifier.startsWith(REMINDER_PREFIX)) await cancelById(old.identifier)
  }
  if (!wanted.length || !(await Notifications.getPermissionsAsync()).granted) return 0
  await ensureNotificationSetup()
  for (const r of wanted) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at), channelId: CHANNEL_ID },
    })
  }
  return wanted.length
}

/** The same for free-trial and loan due reminders (N19, N20). Safe to call repeatedly. */
export const refreshPlanReminders = async () => {
  const wanted = planReminders((await fetchSubscriptions()).map(toPlain), await fetchLoans())
  for (const old of await Notifications.getAllScheduledNotificationsAsync()) {
    if (PLAN_REMINDER_PREFIXES.some(p => old.identifier.startsWith(p))) await cancelById(old.identifier)
  }
  if (!wanted.length || !(await Notifications.getPermissionsAsync()).granted) return 0
  await ensureNotificationSetup()
  for (const r of wanted) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at), channelId: CHANNEL_ID },
    })
  }
  return wanted.length
}

/**
 * Roll lapsed billing dates forward, reschedule every reminder and re-check card limits.
 * Called on app start, after sync, and whenever subscriptions change.
 */
export const refreshReminders = async () => {
  const perm = await Notifications.getPermissionsAsync()
  const subs = await fetchSubscriptions()
  for (const sub of subs) {
    if (sub.is_active && sub.next_billing_date <= Date.now()) {
      await updateSubscription(sub, { next_billing_date: rollForward(sub.next_billing_date, sub.billing_cycle) })
    }
    if (perm.granted) await scheduleSubscriptionReminder(sub)
  }
  if (perm.granted) await checkCardLimits()
  if (perm.granted) await checkSalaryArrived().catch(e => console.error('Salary check failed', e))
  await refreshPassReminders().catch(e => console.error('Passing-through reminders failed', e))
  await refreshPlanReminders().catch(e => console.error('Trial and loan reminders failed', e))
}

/**
 * Immediate notification for a transaction whose payee we could not work out. Tapping it
 * opens the app (Needs attention card); the "Name it" action takes the name inline.
 */
export const notifyNeedsName = async (tx) => {
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted) return null
  await ensureNotificationSetup()
  const incoming = tx.type === 'CREDIT' || tx.type === 'REFUND'
  const mode = tx.payment_mode ? ` via ${tx.payment_mode}` : ''
  return Notifications.scheduleNotificationAsync({
    content: {
      title: `${formatMoney(tx.amount)} ${incoming ? 'received' : 'paid'}${mode}`,
      body: incoming ? 'Who was this from? Tap to name it.' : 'Who was this to? Tap to name it.',
      categoryIdentifier: NEEDS_NAME_CATEGORY,
      data: { transactionId: tx.id },
    },
    trigger: null,
  })
}

/**
 * Handle the user's reply from the notification. Returns true when it was a name reply.
 */
export const handleNotificationResponse = async (response) => {
  if (!response || response.actionIdentifier !== NAME_ACTION) return false
  const id = response.notification.request.content.data && response.notification.request.content.data.transactionId
  const name = (response.userText || '').trim()
  if (!id || !name) return false
  await nameTransactionById(id, name)
  return true
}

/** Generic heads-up (unusual spend, duplicate charge, budget). Skipped without notification permission. */
export const notifyAlert = async (title, body, data = {}) => {
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted) return null
  await ensureNotificationSetup()
  return Notifications.scheduleNotificationAsync({ content: { title, body, data }, trigger: null })
}

const LEVEL_RANK = { ok: 0, warning: 1, over: 2 }

/**
 * Tell the user when a budget reaches 80% or 100% for the month. Each level is announced
 * once per budget per month.
 */
export const checkBudgets = async () => {
  const settings = await getSettings()
  if (!settings.alertsBudget) return
  const budgets = (await fetchBudgets()).map(toPlain)
  if (!budgets.length) return

  const month = await currentBudgetPeriod()
  const txs = await fetchTransactionsBetween(month.start, month.end)
  const status = budgetStatus(budgets, aggregateSpend(txs, month.start, month.end), month.end)
  const alerts = {}
  for (const [k, v] of Object.entries(settings.budgetAlerts || {})) if (k.startsWith(`${month.start}:`)) alerts[k] = v

  let changed = Object.keys(alerts).length !== Object.keys(settings.budgetAlerts || {}).length
  for (const row of [status.overall, ...status.categories].filter(Boolean)) {
    const key = `${month.start}:${row.id}`
    if (LEVEL_RANK[row.level] <= LEVEL_RANK[alerts[key] || 'ok']) continue
    const name = row.category === 'ALL' ? 'Overall budget' : `${categoryLabel(row.category)} budget`
    await notifyAlert(
      row.level === 'over' ? `${name} exceeded` : `${name} at ${Math.round(row.ratio * 100)}%`,
      `${formatMoney(row.spent)} spent of ${formatMoney(row.amount)}.`
    )
    alerts[key] = row.level
    changed = true
  }
  if (changed) await updateSettings({ budgetAlerts: alerts })
}
