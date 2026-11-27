// Offline merchant matcher for the bundled India list (DESIGN.md N13). Pure: no storage, no network.
// The user's own rules and choices (step 1) belong to the caller and always win over this result.
// No typo or fuzzy matching. When in doubt it returns null so the app asks.
import { INDIA_MERCHANTS, GATEWAY_WORDS, AMBIGUOUS_ALONE } from '../regions/india/merchants'

const normalise = (s) => String(s || '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()

const INDEX = INDIA_MERCHANTS.flatMap(entry => entry.aliases.map(alias => ({ alias, entry })))
const GATEWAYS = new Set(GATEWAY_WORDS)

// Words that may surround an `exact` brand without turning it into some other name.
const FILLER = new Set(('pvt private ltd limited llp india in com www online payment payments pay paid services service ' +
  'technologies technology tech solutions internet retail the of and co corp corporation upi merchant order orders ' +
  'store stores bill bills recharge autopay mandate ecom pos mumbai delhi new bangalore bengaluru chennai hyderabad ' +
  'kolkata pune gurgaon gurugram noida kochi ahmedabad ind google').split(' '))

const PERSON_TITLE = /^(?:mr|mrs|ms|miss|shri|smt|kumari)\b/
const UNKNOWN_PAYEE = /^(?:unknown(?: vendor| merchant| payee)?)?$/
const BANKS = '(?:hdfc|icici|sbi|state bank of india|axis|kotak(?: mahindra)?|idfc(?: first)?|indusind|yes|federal|canara|' +
  'union|indian|indian overseas|bank of baroda|bank of india|punjab national|pnb|rbl|au small finance|idbi|' +
  'south indian|karnataka|city union|bandhan|dbs|hsbc|citi|standard chartered|paytm payments|india post payments)'
const BANK_ONLY = new RegExp(`^(?:${BANKS})(?: bank)?(?: of india)?(?: ltd| limited)?$|^bank of (?:baroda|india)$`)

// Everything from the first of these onward is advice or advertising, not the payment.
const FOOTER = /(?:\bnot (?:you|u|done by you)\b|\bif (?:not|this)\b|\bcall\b|\bsms\s+\w*block|\bblock\w*\s+(?:upi|card)\b|\bto (?:report|dispute|block)\b|\bdownload\b|\binstall\b|\bclick\b|\bvisit\b|\boffers?\b|\bt\s*&\s*c|\btnc\b|\bearn\b|\bget\s|\bwin\s|\benjoy\b|\bshop\s|\bconvert\b|\bapply\b|https?:|\bwww\.)[\s\S]*$/i
// "HDFC Bank A/c", "ICICI Bank Credit Card": the account or card used, never the other side.
const OWN_BANK = new RegExp(`\\b(?:(?:amazon pay|flipkart|swiggy|myntra|airtel|indian oil|indianoil|tata neu)\\s+)?${BANKS}\\s+(?:bank(?:\\s+(?:ltd|limited))?(?:\\s+(?:credit|debit))?(?:\\s+card)?|(?:credit|debit)\\s+card|card|a\\/c|acct|ac)(?![a-z])`, 'gi')
const VPA_IN_TEXT = /[a-z0-9._-]{2,}@[a-z][a-z0-9]+/i
// Google Pay handles, which are mostly people.
const PERSONAL_HANDLE = /^ok(?:axis|sbi|icici|hdfcbank)$/
const VPA_SUFFIX = new Set([...FILLER, ...GATEWAY_WORDS, 'food', 'foods', 'billpay', 'qr'])

const contains = (haystack, needle) => ` ${haystack} `.includes(` ${needle} `)

/** Is every word outside the alias harmless business filler? */
const onlyFillerAround = (text, alias) =>
  ` ${text} `.replace(` ${alias} `, ' ').split(' ')
    .every(w => !w || FILLER.has(w) || GATEWAYS.has(w) || /\d/.test(w))

const outcomeKey = (e) => `${e.confidence ? e.kind : null}|${e.group}|${e.sub}`

/**
 * The entry with the longest alias found as whole words, or null when two equally long names
 * disagree. So "amazon fresh" beats "amazon". `exact` entries are skipped unless allowed.
 */
const findBrand = (text, allowExact) => {
  if (!text) return null
  const hits = INDEX.filter(({ alias, entry }) =>
    contains(text, alias) && (!entry.exact || (allowExact && onlyFillerAround(text, alias))))
  if (!hits.length) return null
  const longest = Math.max(...hits.map(h => h.alias.length))
  const best = hits.filter(h => h.alias.length === longest)
  if (new Set(best.map(h => outcomeKey(h.entry))).size > 1) return null
  return best[0].entry
}

const result = (entry, confidence, reason) => ({
  kind: entry.kind, group: entry.group, sub: entry.sub, displayName: entry.name, confidence, reason,
})

/** A brand hit, raised by a clue elsewhere in the payee or message. */
const fromBrand = (entry, context, reason, cap = null) => {
  const clue = (entry.clues || []).find(cl => cl.words.some(w => contains(context, w)))
  const chosen = clue ? { ...entry, ...clue } : entry
  if (!chosen.confidence) return null
  return result(chosen, cap || chosen.confidence, clue && !cap ? 'brand-with-clue' : reason)
}

/**
 * True when `name` is nothing but a short word that is also a person's name (reference numbers
 * aside) and neither the payee nor the message says which was meant.
 */
const bareAmbiguous = (name, context) => {
  const word = name.split(' ').filter(w => !/\d/.test(w)).join(' ')
  const clues = Object.prototype.hasOwnProperty.call(AMBIGUOUS_ALONE, word) ? AMBIGUOUS_ALONE[word] : null
  return !!clues && !clues.some(w => contains(context, w))
}

/** A brand in the UPI id:the whole name before "@", or its first part followed only by filler. */
const brandFromVpa = (vpa) => {
  const [local, handle] = String(vpa || '').toLowerCase().split('@')
  if (!local || !handle || PERSONAL_HANDLE.test(handle)) return null
  const parts = local.split(/[^a-z0-9]+/).filter(Boolean)
  while (parts.length > 1 && GATEWAYS.has(parts[0])) parts.shift()
  const whole = parts.join('')
  const restIsFiller = parts.slice(1).every(p => VPA_SUFFIX.has(p) || /^\d+$/.test(p))
  const hit = INDEX.find(({ alias }) => alias.replace(/ /g, '') === whole) ||
    (restIsFiller ? INDEX.find(({ alias }) => alias === parts[0]) : null)
  return hit ? hit.entry : null
}

const wording = (kind, displayName, confidence) =>
  ({ kind, group: null, sub: null, displayName, confidence, reason: 'wording' })

// Step 4 for a payee such as "ACH D- ABC LTD-SIP". "Sip" and "Emi" can also be names, so each
// needs a payment word beside it. NACH, ACH or ECS alone only says the payment is automatic.
const PAYEE_WORDING = [
  [/^sip$|\bsip (?:instal\w*|debit|mandate|payment|\d+)\b|\b(?:ach|nach|ecs|mf)\b.*\bsip\b|\bsip\b.*\b(?:ach|nach|ecs|mf)\b/,
    wording('INVEST', 'SIP', 'sure')],
  [/^emi$|\bloan (?:emi|repayment|instal\w*)\b|\bemi (?:debit|payment|instal\w*|\d+)\b|\b(?:ach|nach|ecs|loan)\b.*\bemi\b|\bemi\b.*\b(?:ach|nach|ecs|loan)\b/,
    wording('LOAN', 'Loan EMI', 'sure')],
  [/\b(?:home|personal|car|auto|education|gold|vehicle) loan\b/, wording('LOAN', 'Loan payment', 'suggest')],
  [/\bcredit card (?:bill|payment|dues)\b|\bcc bill\b/, wording('TRANSFER', 'Card bill payment', 'suggest')],
  [/\batm (?:cash|wdl|withdrawal)\b|\bcash withdrawal\b/, wording('CASH', 'Cash withdrawal', 'sure')],
]

// The same for the message body, used only when the payment has no payee. These two come before
// any brand search because they say what moved, whichever names the message mentions.
const MOVEMENT_WORDING = [
  [/\b(?:paid|payment)\b[^.]{0,40}\btowards\b[^.]{0,40}\bcredit card\b|\bcredit card (?:bill )?payment\b/i,
    wording('TRANSFER', 'Card bill payment', 'sure')],
  [/\bwithdrawn\b[^.]{0,30}\batm\b|\batm (?:cash )?(?:wdl|withdrawal)\b/i, wording('CASH', 'Cash withdrawal', 'sure')],
]
const PURPOSE_WORDING = [
  [/\b(?:towards|for)\s+(?:(?:your|ur|the|a)\s+)?(?:[a-z]+\s+){0,3}sip\b|\bsip\s+(?:instal\w*|debit\w*|payment)\b|\bsip of (?:rs|inr)\b/i,
    wording('INVEST', 'SIP', 'sure')],
  [/\b(?:towards|for)\s+(?:(?:your|ur|the|a)\s+)?(?:[a-z]+\s+){0,3}emi\b|\bloan\s+(?:emi|repayment|instal\w*)\b|\bemi\s+(?:of\s+(?:rs|inr)|debit\w*|payment|instal\w*)/i,
    wording('LOAN', 'Loan EMI', 'sure')],
]

// Text that offers an EMI instead of reporting one.
const EMI_OFFER = /\b(?:convert\w*|eligible|pre-?approved|no[- ]cost emi|easy emi)\b/i
const LOAN_PAYEE_RULES = PAYEE_WORDING.filter(([, r]) => r.kind === 'LOAN')
const LOAN_PURPOSE_RULES = PURPOSE_WORDING.filter(([, r]) => r.kind === 'LOAN')

/**
 * Clear EMI or loan-repayment wording in the payee or the message (N16). An automatic-debit code
 * (NACH, ACH, ECS) alone never counts. A person's payee name is never read as wording.
 */
export const emiWording = (payee, text) => {
  const name = normalise(payee)
  if (PERSON_TITLE.test(name)) return false
  if (LOAN_PAYEE_RULES.some(([re]) => re.test(name))) return true
  const body = String(text || '')
  if (EMI_OFFER.test(body)) return false
  const own = body.replace(FOOTER, ' ').replace(OWN_BANK, ' ')
  return LOAN_PURPOSE_RULES.some(([re]) => re.test(own))
}

const firstWording = (rules, text) => {
  const rule = rules.find(([re]) => re.test(text))
  return rule ? { ...rule[1] } : null
}

/**
 * Classify an outgoing payment.
 *   payee, vpa, text: as parsed from the message or typed; any may be missing.
 *   region: region id; only 'IN' is ever matched.
 *   type: optional 'DEBIT' | 'CREDIT' | 'REFUND'. Money coming in is never classified here.
 * Returns { kind, group, sub, displayName, confidence: 'sure'|'suggest', reason } or null.
 * `group` and `sub` are null for kinds other than SPEND.
 */
export const matchMerchant = ({ payee, vpa, text, region, type } = {}) => {
  if (region !== 'IN') return null
  if (type && type !== 'DEBIT') return null

  let name = String(payee || '')
  let id = vpa || null
  const inPayee = name.match(VPA_IN_TEXT)
  if (inPayee) {
    id = id || inPayee[0]
    name = name.replace(inPayee[0], ' ').replace(/\bvpa\b/i, ' ')
  }
  name = normalise(name)
  if (PERSON_TITLE.test(name)) return null

  const body = String(text || '').replace(FOOTER, ' ')
  const ownBankRemoved = body.replace(OWN_BANK, ' ')
  const context = `${name} ${normalise(ownBankRemoved)}`

  // Step 2, the UPI id, and step 3, the payee's name.
  const idBrand = brandFromVpa(id)
  const nameBrand = findBrand(name, true)
  if (nameBrand) {
    // A known payee name wins; a disagreeing UPI id only lowers it to a suggestion.
    const clash = idBrand && idBrand.confidence && outcomeKey(idBrand) !== outcomeKey(nameBrand)
    // A matching merchant UPI id is the other clue a bare ambiguous word can have.
    const backed = idBrand && outcomeKey(idBrand) === outcomeKey(nameBrand)
    const unsure = clash || (!backed && bareAmbiguous(name, context))
    return fromBrand(nameBrand, context, 'brand', unsure ? 'suggest' : null)
  }

  const unnamed = UNKNOWN_PAYEE.test(name) || BANK_ONLY.test(name) ||
    name.split(' ').every(w => GATEWAYS.has(w) || FILLER.has(w) || /^\d+$/.test(w))
  // Beside a different, unrecognised name, the UPI id is only a hint.
  const bareId = (v) => bareAmbiguous(normalise(String(v).split('@')[0]), normalise(body.replace(VPA_IN_TEXT, ' ')))
  if (idBrand) return fromBrand(idBrand, context, 'upi-id', unnamed && !bareId(id) ? null : 'suggest')
  const fromPayee = firstWording(PAYEE_WORDING, name)
  if (fromPayee) return fromPayee
  // A name we do not know may be a person: nothing else in the message may classify it.
  if (!unnamed) return null

  // No payee. A UPI id in hand or in the message is then the other side, so it decides alone.
  const written = id || (body.match(VPA_IN_TEXT) || [])[0]
  if (written) {
    const known = brandFromVpa(written)
    return known ? fromBrand(known, context, 'upi-id', bareId(written) ? 'suggest' : null) : null
  }
  const movement = firstWording(MOVEMENT_WORDING, body)
  if (movement) return movement
  const textBrand = findBrand(normalise(ownBankRemoved), false)
  if (textBrand) return fromBrand(textBrand, context, 'brand-in-text', 'suggest')
  return firstWording(PURPOSE_WORDING, ownBankRemoved)
}
