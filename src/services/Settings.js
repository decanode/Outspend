import AsyncStorage from '@react-native-async-storage/async-storage'

const KEY = 'outspend:settings:v1'
export const DEFAULT_IMPORT_DAYS = 90
export const TRIAL_DAYS = 30

export const DEFAULT_SETTINGS = {
  isOnboarded: false,
  onboardingStartDate: null, // ms epoch: how far back the SMS import reaches
  trialStartedAt: null,
  lastEntitledAt: null, // last time Play confirmed an active subscription
  lastImportedTimestamp: null, // newest SMS timestamp processed
  lastAuditAt: null, // last time the daily audit ran
  smsPermission: false,
  notificationAccessAccepted: false, // read the explanation and chose to turn on payment notifications (Android)
  notificationNudgeDismissedAt: null, // when "Later" was last tapped on the Today prompt. Not backed up.
  dismissedSubscriptions: [], // keys of suggestions the user dismissed
  planGroups: {}, // tracked item id or suggestion key -> 'EMI' | 'SUB', where the user chose the group
  cardAlerts: {}, // cardId -> { cycle, level } already notified
  hasSeenSmsPrompt: false,
  lockEnabled: false, // app lock on (uses the phone's own screen lock)
  region: null, // country preset id (null = guess from the phone until chosen)
  currency: null, // only used for the "Other country" preset
  numberStyle: 'AUTO', // AUTO = follow the country; IN = 12,34,567; INTL = 1,234,567
  cashPocketId: null, // the cash account ATM withdrawals go into (null = the oldest cash account)
  salarySource: null, // { key, merchant } once the user confirms who pays their salary: cycles start at those credits
  salaryDismissed: [], // merchant keys the user said are NOT salary
  salaryNudgedMonth: null, // 'YYYY-MM' of the last "has your salary arrived?" nudge
  alertsAnomaly: true, // unusual-spend and duplicate-charge alerts
  alertsBudget: true, // budget threshold alerts
  budgetAlerts: {}, // `${periodStart}:${budgetId}` -> level already notified
  themePreference: 'system', // 'system' | 'light' | 'dark'
  voyageGentle: true, // N23: gentle mode caps the sea at choppy and never shows a whirlpool
  voyagePreviousTier: null, // N23: the boat last shown, so a drop in net worth has to be real before the boat changes
  voyageIncome: null, // N23: monthly take-home the user typed, used when no salary has been seen
  voyageSummary: null, // N23: what the last voyage looked like (period, open loans, real sea), so the next one can tell what changed. Not backed up.
  voyageSetupDone: false, // N23: the five set-up steps were finished or skipped
  voyageSetupDismissed: false, // N23: "Later" on the Today card. Not backed up.
  voyageStormNotified: null, // N23: period key of the last storm warning notification. Not backed up.
  voyageRescueSeen: null, // N23: period key whose rescue sheet was dismissed with "keep going". Not backed up.
  accountSetupDismissed: false, // N21: "Later" on the Today card. Not backed up.
  haptics: true, // a light vibration after saving, sorting, deleting and settling
  potSeen: null, // N18: the pot as last looked at (services/PotMotion), so a change animates once. Not backed up.
  captureLog: [],// iPhone: what happened to the last automation messages (services/CaptureStatus). Not backed up.
}

let cache = null

export const loadSettings = async () => {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    cache = { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) }
  } catch {
    cache = { ...DEFAULT_SETTINGS }
  }
  return cache
}

export const getSettings = async () => cache || loadSettings()

/** Synchronous read of the already-loaded settings (defaults before startup finishes). */
export const peekSettings = () => cache || DEFAULT_SETTINGS

export const updateSettings = async (patch) => {
  const current = await getSettings()
  cache = { ...current, ...patch }
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(cache))
  } catch (e) {
    console.error('Failed to persist settings', e)
  }
  return cache
}

export const resetSettings = async () => {
  cache = { ...DEFAULT_SETTINGS }
  try {
    await AsyncStorage.removeItem(KEY)
  } catch { /* ignore */ }
  return cache
}
