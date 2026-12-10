import { getSettings, updateSettings } from './Settings'
import { notifyAlert } from './NotificationService'
import { loadVoyageState } from '../data/voyage'
import { stormWarningDue } from '../voyage/alerts'

/**
 * After a change, tell the user once per period when the real sea reaches a storm warning.
 * Does nothing until the voyage set-up is done. `notify` can be replaced in tests.
 */
export const checkVoyageStorm = async ({ notify = notifyAlert, now = Date.now() } = {}) => {
  const settings = await getSettings()
  if (!settings.voyageSetupDone || settings.alertsBudget === false) return false
  const { state } = await loadVoyageState(now)
  const periodKey = state.summary && state.summary.periodKey
  const r = stormWarningDue({ state, settings, periodKey })
  if (!r.due) return false
  await notify(r.title, r.body)
  await updateSettings({ voyageStormNotified: r.key })
  return true
}
