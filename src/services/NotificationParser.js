// Payment notifications -> the message shape the SMS pipeline already reads. Pure: no native or DB
// imports. The notification text is read here, on the phone, and the only things kept afterwards
// are the parsed transaction (as for an SMS) and the same text on the saved row.
//
// Reading itself is done by the existing parser (RegexEngine.analyzeSms); this file decides which
// notifications are payments at all, using rules from regions/india/notificationRules.json:
// a generic set, plus an optional set per app.
import defaultRules from '../regions/india/notificationRules.json'

const MAX_FIELD = 2000

const compile = (list) => (list || []).map(s => new RegExp(s, 'i'))

/** Rules as regexes: { apps, ignore: { generic, byPackage }, merchant: { generic, byPackage } }. */
export const compileRules = (rules = defaultRules) => ({
  apps: rules.apps || [],
  ignore: {
    generic: compile(rules.generic && rules.generic.ignore),
    byPackage: Object.fromEntries(Object.entries(rules.packages || {}).map(([p, r]) => [p, compile(r.ignore)])),
  },
  merchant: {
    generic: compile(rules.generic && rules.generic.merchant),
    byPackage: Object.fromEntries(Object.entries(rules.packages || {}).map(([p, r]) => [p, compile(r.merchant)])),
  },
})

const COMPILED = compileRules()

export const defaultAllowlist = (rules = COMPILED) => rules.apps.map(a => a.package)

const clean = (v) => (typeof v === 'string' ? v.slice(0, MAX_FIELD) : '')

/** One queued line from the native side, as an object, or null when it is not a usable notification. */
export const parseQueueLine = (line) => {
  let raw
  try { raw = JSON.parse(line) } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  const pkg = clean(raw.package)
  const postTime = Number(raw.postTime)
  if (!pkg || !Number.isFinite(postTime) || postTime <= 0) return null
  return { package: pkg, title: clean(raw.title), text: clean(raw.text), bigText: clean(raw.bigText), postTime }
}

/** The words of a notification as one line: the title, then the long text when there is one. */
export const notificationText = (n) => {
  const body = n.bigText && n.bigText.length >= (n.text || '').length ? n.bigText : n.text
  return [n.title, body].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

/** Is this a notification to ignore (not a completed payment)? */
export const isIgnorable = (text, pkg, rules = COMPILED) =>
  rules.ignore.generic.some(re => re.test(text)) || (rules.ignore.byPackage[pkg] || []).some(re => re.test(text))

const merchantHint = (text, pkg, rules) => {
  for (const re of [...(rules.merchant.byPackage[pkg] || []), ...rules.merchant.generic]) {
    const m = text.match(re)
    if (m && m[1] && m[1].trim().length > 1) return m[1].trim()
  }
  return null
}

/**
 * A queued notification as a message for the ingest pipeline, or null to drop it: an app that is not
 * allowed, an empty notification, or one that is not a completed payment (a request, a reminder, an
 * offer, a failed or pending payment, a code).
 * allowed: the packages the user's phone is listening to (defaults to the built-in list).
 */
export const notificationToMessage = (n, { allowed = null, rules = COMPILED } = {}) => {
  if (!n || !(allowed || defaultAllowlist(rules)).includes(n.package)) return null
  const text = notificationText(n)
  if (!text || isIgnorable(text, n.package, rules)) return null
  return { sender: n.package, body: text, timestamp: n.postTime, notification: true, merchantHint: merchantHint(text, n.package, rules) }
}

/** Queued lines -> messages (invalid and non-payment ones are dropped). */
export const messagesFromLines = (lines, options) =>
  lines.map(parseQueueLine).map(n => notificationToMessage(n, options)).filter(Boolean)

/** The names of the apps that are listened to, for the explanation screen. */
export const notificationAppNames = (rules = COMPILED) => rules.apps.map(a => a.name)
