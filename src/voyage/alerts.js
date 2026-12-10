// Pure: decides whether the storm warning notification is due. No native or DB imports.

/** Returns { due, key, title, body }. key is the period key, so each period is announced once. */
export const stormWarningDue = ({ state, settings, periodKey } = {}) => {
  const s = settings || {}
  const key = periodKey || null
  const none = { due: false, key, title: '', body: '' }
  if (!state || !key) return none
  if (!s.voyageSetupDone) return none
  if (s.alertsBudget === false) return none
  if (state.rawSea !== 'storm_warning') return none
  if (s.voyageStormNotified === key) return none
  const gentle = s.voyageGentle !== false
  return gentle
    ? { due: true, key, title: 'Heads up', body: "90% of this period's budget is used." }
    : { due: true, key, title: 'Storm warning', body: "90% of this month's budget is used." }
}
