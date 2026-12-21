import { smsExternalId } from '../utils/hash'
import { getRegion, tokenToCurrency, parseNumber, numberPattern } from '../regions'
import { isCardReceiptNotice } from './TransferDetector'
import { ALL_TOKENS, CURRENCIES, CODE_PATTERN } from '../regions/currencies'

// What counts as a money movement is decided by the region's SMS profile (sender format,
// payment modes, extra words) plus English keywords shared by every country. Add a country
// in src/regions/profiles.js; this file should not need to change.

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// "transferred", "trf" and "payment of" are deliberately NOT here: they can mean money out ("transferred
// to Ramesh") or in ("transferred to your account towards salary", "payment of Rs 500 received"), so they
// are resolved by direction below.
const BASE = {
  debit: ['debited', 'debit alert', 'debit of', 'spent', 'paid', 'sent', 'withdrawn', 'purchase', 'purchased', 'txn of', 'transaction of', 'used for'],
  credit: ['credited', 'credit alert', 'credit of', 'received', 'deposited', 'added to'],
  refund: ['refund', 'refunded', 'reversal', 'reversed', 'cashback'],
}

// Messages that look like money but are not a completed movement. Each carries the reason that is
// shown to the user when it is skipped. A "soft" pattern is boilerplate that also appears inside a
// genuine confirmation ("Autopay successful. Next due date 25 Oct"), so it only rejects when the
// message shows no sign that something was actually completed.
const REJECTS = [
  { reason: 'otp', re: /\b(?:otp|one[- ]time password|verification code|passcode)\b/i },
  { reason: 'otp', re: /\bdo not share\b/i },
  // The bank telling the SENDER that the other side received a transfer ("NEFT ... credited to the beneficiary account").
  // The money is not coming to this phone's owner, and the payment itself is already in the "paid" or "debited" message.
  { reason: 'confirmation', re: /\b(?:credited\s+to\s+(?:the\s+|your\s+)?(?:beneficiary|payee)|(?:beneficiary|payee)(?:'s)?\s+(?:a\/c|ac|acct|account)\s+(?:has\s+been\s+|is\s+|was\s+)?credited)\b/i },
  { reason: 'promo', re: /\b(?:offer|congratulations|pre-?approved|apply now|lowest interest|click here|kyc|upgrade your|limited period|t&c apply|tc apply)\b/i },
  { reason: 'failed', re: /\b(?:failed|declined|unsuccessful|not processed|could not be processed|insufficient)\b/i },
  { reason: 'reminder', re: /\b(?:will be debited|has requested|requested money|collect request|statement for|e-?statement|reminder)\b/i },
  { reason: 'reminder', soft: true, re: /\b(?:is due|payment due|minimum amount due|due date|due on|autopay.*(?:scheduled|registered))\b/i },
]

// A failed payment adds nothing, unless the bank says the money has already come back.
const RETURNED = [
  /\b(?:has been|have been|had been|was|were|is|got|stands)\s+(?:successfully\s+)?(?:reversed|refunded|credited back)\b/i,
  /\b(?:reversed|refunded|credited back)\s+(?:back\s+)?(?:to|into|in)\s+(?:your\s+|ur\s+|the\s+)?(?:[a-z]+\s+){0,2}?(?:a\/c|ac|acct|account|card|wallet)\b/i,
]
// A promise, a condition, a question or a "not" in the same sentence leaves it in doubt.
const NOT_YET = /\b(?:will|shall|would|may|might|can|could|should|to be|going to|if|in case|unless|not|yet|being|initiated|expected|request(?:ed)?|within|pending|soon|please|kindly|to get|claim)\b|n't\b|\?/i
const SENTENCE_BREAK = /(?<!\b(?:rs|no|ac|acct))(?:[.!;]\s+|(?<=\?)\s*)/i

/** True only when the text clearly says the money is back, and names no second, different amount. */
const saysMoneyCameBack = (text, c, region) => {
  const sentences = text.split(SENTENCE_BREAK)
  if (!sentences.some(s => RETURNED.some(re => re.test(s)) && !NOT_YET.test(s))) return false
  // "If not reversed, call us" or "it will be reversed" anywhere takes the certainty away.
  if (sentences.some(s => /\b(?:revers|refund|credited back)/i.test(s) && NOT_YET.test(s))) return false
  const amounts = [...text.matchAll(new RegExp(c.prefix.source, 'ig'))].map(m => parseNumber(m[2], region.decimal))
  return new Set(amounts).size <= 1
}

const COMPLETED = /\b(?:successful(?:ly)?|received|paid|debited|credited|processed|thank you|has been (?:paid|credited|debited))\b/i

const wordsRe = (words) => new RegExp(`\\b(?:${words.map(escapeRe).join('|')})\\b`, 'i')

const compiled = new Map()

/** Build (and cache) every regex a region needs. */
const compile = (region) => {
  const key = `${region.id}|${region.currency}|${region.decimal}`
  if (compiled.has(key)) return compiled.get(key)

  const homeTokens = new Set((CURRENCIES[region.currency] || { tokens: [] }).tokens)
  // Symbols (£ € $ S$ ...) and ISO codes are recognised everywhere. Letter abbreviations like
  // "Rs", "R", "RM" are only trusted for the home currency, to avoid reading "Ref R12" as money.
  const tokens = ALL_TOKENS.filter(({ token, code }) => !/^[A-Za-z.]+$/.test(token) || token === code || homeTokens.has(token))
  const tokenPattern = tokens.map(t => escapeRe(t.token)).join('|')
  const num = numberPattern(region.decimal)
  const profile = region.sms
  const extras = profile.extraKeywords || {}

  const c = {
    tokenPattern,
    prefix: new RegExp(`(?<![A-Za-z0-9])(${tokenPattern})\\s?(${num})`, 'i'),
    suffix: new RegExp(`(${num})\\s?(${CODE_PATTERN})\\b`, 'i'),
    balance: new RegExp(`(?:avl|avail(?:able)?|total|closing|clear|current|ledger)\\.?\\s*(?:bal(?:ance)?)\\.?\\s*(?:is|:|-)?\\s*(?:(?:${tokenPattern})\\s?)?(?:${num})(?:\\s?(?:${CODE_PATTERN})\\b)?`, 'i'),
    stated: new RegExp(
      `\\b((?:(?:avl|avbl|avail(?:able)?|a\\/c|ac|acct|account|updated|total|closing|clear|current|ledger|new|net)\\.?\\s*)*)bal(?:ance)?\\b\\.?` +
      `(?:\\s+(?:in|of)\\s+(?:your\\s+)?(?:a\\/c|ac|acct|account)(?:\\s*no\\.?)?\\s*[x*]*\\d+)?` +
      `\\s*(?:is\\b)?\\s*(?:[:=]|-\\s)?\\s*(-\\s?)?(?:(${tokenPattern})\\s?)?(-\\s?)?(${num})(?!\\d|[-/.:]\\d)(?:\\s?(${CODE_PATTERN})\\b)?(\\s*dr\\b)?`, 'ig'),
    bare: new RegExp(`(?:debited|credited|spent|paid|sent|received|withdrawn)\\s+(?:by|with|for|of)?\\s*(${num})`, 'i'),
    currencyStart: new RegExp(`^(?:${tokenPattern})(?![A-Za-z])`, 'i'),
    debit: wordsRe([...BASE.debit, ...(extras.debit || [])]),
    credit: wordsRe([...BASE.credit, ...(extras.credit || [])]),
    refund: wordsRe(BASE.refund),
    reject: [...REJECTS, ...(extras.reject || []).map(w => ({ reason: 'promo', re: wordsRe([w]) }))],
  }
  compiled.set(key, c)
  return c
}

const VPA = /([a-z0-9._-]{2,}@[a-z][a-z0-9]{1,})/i

export const extractVpa = (text, region = getRegion()) => {
  if (!region.sms.vpa) return null
  const m = (text || '').match(VPA)
  return m ? m[1] : null
}

const extractLast4 = (body) => {
  const m = body.match(/(?:a\/c|ac(?:ct)?|account|card)[^0-9]{0,18}?(\d{4})\b/i)
  return m ? m[1] : null
}

const detectPaymentMode = (body, region) => {
  const p = region.sms
  if (p.vpa && VPA.test(body)) return p.paymentModes.some(m => m.name === 'UPI') ? 'UPI' : null
  const hit = p.paymentModes.find(m => m.re.test(body))
  return hit ? hit.name : null
}

const CLEAN_STOP = '(?=\\s+(?:on|via|ref|refno|upi|txn|using|from|for|dated|date|info|avl|bal|if|call|not|with|ending)\\b|\\s*[(.,;:]|\\s+-\\s|$)'
const NAME = "([A-Za-z0-9][A-Za-z0-9 &'_@\\-*/]{1,40}?)"
const OWN_ACCOUNT = /^(?:a\/c|ac|acct|account|your|card|xx|x{2,}|bank|the)\b/i

const titleCase = (s) =>
  s === s.toUpperCase() && /[A-Z]/.test(s)
    ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())
    : s

// Things that follow "on" or "to" in a bank text but are not a payee: a date ("on December 21", "on 21st Dec"), a time,
// a payment mode, or the boilerplate "To dispute, call ...". A wrong payee also stops two copies of one payment from
// being recognised as the same.
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const NOT_A_PAYEE = new RegExp(
  `^(?:${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?|${MONTH}\\.?\\s+\\d{4})\\b` +
  '|^(?:dispute|disputes|hours?|hrs?|today|yesterday|date|time|neft|imps|rtgs|upi|net\\s?banking|mobile\\s?banking|internet\\s?banking)$' +
  '|^\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}$|^\\d{1,2}[:.]\\d{2}',
  'i',
)

const cleanMerchant = (raw, c) => {
  let m = raw.replace(/^vpa\s+/i, '').replace(/\s+/g, ' ').trim().replace(/[-_/:*]+$/, '').trim()
  if (!m || m.length < 2 || /^\d+$/.test(m)) return null
  if (OWN_ACCOUNT.test(m) || c.currencyStart.test(m) || NOT_A_PAYEE.test(m)) return null
  return titleCase(m)
}

export const extractMerchant = (body, type, region = getRegion()) => {
  const c = compile(region)
  const patterns = type === 'DEBIT'
    ? [
        new RegExp(`\\bat\\s+${NAME}${CLEAN_STOP}`, 'i'),
        new RegExp(`\\b(?:to|towards|trf to)\\s+(?:vpa\\s+)?${NAME}${CLEAN_STOP}`, 'i'),
        new RegExp(`\\bon\\s+([A-Za-z][A-Za-z0-9 &'_\\-]{2,30}?)${CLEAN_STOP}`, 'i'),
      ]
    : [
        new RegExp(`\\bfrom\\s+(?:vpa\\s+)?${NAME}${CLEAN_STOP}`, 'ig'),
        new RegExp(`\\bby\\s+(?:vpa\\s+)?${NAME}${CLEAN_STOP}`, 'ig'),
        new RegExp(`\\bat\\s+${NAME}${CLEAN_STOP}`, 'ig'),
      ]
  for (const re of patterns) {
    // Scan every occurrence: the first "by"/"to" is often "by Rs.500" or "to your a/c".
    for (const m of body.matchAll(new RegExp(re.source, 'ig'))) {
      const cleaned = cleanMerchant(m[1], c)
      if (cleaned) return cleaned
    }
  }
  return null
}

export const isTransactionalSender = (sender, region = getRegion()) => {
  const p = region.sms
  return !!sender && p.senderPattern.test(sender) && !(p.promoSender && p.promoSender.test(sender))
}

/** Find the transaction amount and its currency; the balance clause is removed beforehand. */
const matchAmount = (text, c, region) => {
  let m = text.match(c.prefix)
  if (m) return { amount: parseNumber(m[2], region.decimal), currency: tokenToCurrency(m[1], region.currency) }
  m = text.match(c.suffix)
  if (m) return { amount: parseNumber(m[1], region.decimal), currency: m[2].toUpperCase() }
  m = text.match(c.bare)
  if (m) return { amount: parseNumber(m[1], region.decimal), currency: region.currency }
  return null
}

// Words that turn "balance" into something other than the money in this account.
const NOT_ACCOUNT_BALANCE = /\b(?:min(?:imum)?|outstanding|rewards?|points?|loan|due|overdue|credit|opening|previous|average|monthly|required|maintain|card)\b[\s.:-]{0,5}$/i

/**
 * The account balance a message states, in the home currency, or null. Cautious on purpose: no
 * negative or overdrawn figures, no limits or dues, and nothing when two figures disagree. A figure
 * with no currency counts only after "available".
 */
export const extractStatedBalance = (body, region = getRegion()) => {
  if (!body) return null
  const c = compile(region)
  const values = new Set()
  for (const m of body.matchAll(c.stated)) {
    const [, qualifier, sign1, token, sign2, figure, code, overdrawn] = m
    if (NOT_ACCOUNT_BALANCE.test(body.slice(Math.max(0, m.index - 25), m.index))) continue
    if (!token && !code && !/av(?:b?l|ail)/i.test(qualifier)) continue
    if (sign1 || sign2 || overdrawn) return null
    const currency = token ? tokenToCurrency(token, region.currency) : code ? code.toUpperCase() : region.currency
    if (currency !== region.currency) continue
    values.add(parseNumber(figure, region.decimal))
  }
  return values.size === 1 ? [...values][0] : null
}

const SALARY_INFLOW = /\b(?:salary|payroll|neft credit|imps credit|(?:transferred|trf)\s+(?:to|into|in)\s+(?:your|ur|the)\b|(?:to|in|into)\s+your\s+(?:a\/c|ac|account))/i

/**
 * Work out what a message is. Returns { tx } for a completed money movement, or
 * { reject, amount?, currency? } with a reason code when it is not:
 *   not_bank_sender | otp | promo | failed | reminder | no_amount | no_direction
 * `amount` is the figure found in a rejected message (when there is one), so the user can review
 * and add it by hand.
 *
 * options.notification: the text is a payment notification (sender is the app's package name): the sender check
 * is skipped and the source is NOTIFICATION. options.merchantHint is a payee an app's own rule found.
 * options.shared: the text was handed over by the user (iPhone share sheet) and has no sender. The
 * sender check is skipped, and the id depends only on the text, so sharing it twice adds it once.
 */
export const analyzeSms = (sender, body, timestamp, region = getRegion(), options = {}) => {
  if (!options.shared && !options.notification && !isTransactionalSender(sender, region)) return { reject: 'not_bank_sender' }
  if (!body) return { reject: 'no_amount' }
  const c = compile(region)

  // Pull the balance clause out first so "Avl Bal Rs 5,000" is never read as the amount.
  const withoutBalance = body.replace(c.balance, ' ')
  const found = matchAmount(withoutBalance, c, region)
  const hint = found && found.amount > 0 ? { amount: found.amount, currency: found.currency } : {}

  const completed = COMPLETED.test(body.replace(/will be debited/gi, ' '))
  let returned = false
  for (const r of c.reject) {
    if (!r.re.test(body) || (r.soft && completed)) continue
    if (r.reason !== 'failed' || !saysMoneyCameBack(withoutBalance, c, region)) return { reject: r.reason, ...hint }
    returned = true
  }
  if (!found || !(found.amount > 0)) return { reject: 'no_amount' }

  const debitIdx = withoutBalance.search(c.debit)
  const creditIdx = withoutBalance.search(c.credit)
  const hasRefundWord = c.refund.test(withoutBalance)

  let type = null
  if (returned) {
    type = 'REFUND'
  } else if (hasRefundWord && (creditIdx !== -1 || /refund|reversal|reversed/i.test(withoutBalance))) {
    type = 'REFUND'
  } else if (debitIdx !== -1 && (creditIdx === -1 || debitIdx < creditIdx)) {
    type = 'DEBIT'
  } else if (creditIdx !== -1) {
    type = 'CREDIT'
  } else if (/\b(?:transferred|trf|salary|payroll|payment of|auto-?pay|auto[- ]?debit|e-?mandate|standing instruction)\b/i.test(withoutBalance)) {
    // No explicit debit/credit word. "Transferred to your account ... salary" is money in; a transfer to
    // anyone else, a payment, or an autopay is money out.
    type = SALARY_INFLOW.test(withoutBalance) ? 'CREDIT' : 'DEBIT'
  }
  // "Payment ... posted to your card" has no word for money in, but it is not money going out.
  if (type !== 'REFUND' && isCardReceiptNotice(body)) type = 'CREDIT'
  if (!type) return { reject: 'no_direction', ...hint }

  const merchant = options.merchantHint || extractMerchant(withoutBalance, type, region)

  return {
    tx: {
      amount: found.amount,
      currency: found.currency,
      merchant: merchant || 'Unknown Vendor',
      type,
      timestamp,
      source: options.notification ? 'NOTIFICATION' : 'SMS',
      raw_text: body,
      needs_review: !merchant,
      external_id: options.shared ? smsExternalId('SHARED', 0, body) : smsExternalId(options.notification ? `notification:${sender}` : sender, timestamp, body),
      last4: extractLast4(withoutBalance),
      payment_mode: detectPaymentMode(withoutBalance, region),
      vpa: extractVpa(withoutBalance, region),
    },
  }
}

/** The transaction draft, or null when the message is not a completed money movement. */
export const parseSmsTransaction = (sender, body, timestamp, region = getRegion()) =>
  analyzeSms(sender, body, timestamp, region).tx || null
