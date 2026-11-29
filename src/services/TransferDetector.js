// Detect money moving between your own accounts/cards, so it is not counted as spending.

const TRANSFER_TEXT = [
  /\bpayment\b.{0,40}\breceived\b.{0,40}\b(?:card|cc)\b/i,
  /\b(?:card|cc)\b.{0,40}\bpayment\b.{0,40}\breceived\b/i,
  /\b(?:self|own)[- ]?(?:account\s+)?transfer\b/i,
  /\bto self\b|\bown account\b/i,
  /\bcred\.club\b|@cred\b/i,
  /\b(?:add(?:ed)?|load(?:ed)?|top[- ]?up)\b.{0,20}\bwallet\b/i,
]

// A notice that a card bill was paid. "Paid to X using your credit card" is a purchase, so nothing
// like "using" or "via" may stand between the payment word and the card.
const CARD_PAYMENT_TEXT = [
  /\b(?:paid|payment|pmt|auto-?pay)\b(?:(?!\b(?:using|via|with|on|from|at|by)\b)[^;]){0,50}?\b(?:towards|to|for)\s+(?:your\s+|ur\s+|the\s+)?(?:[a-z]+\s+){0,3}?(?:credit\s*card\b|cc\s+(?:bill|payment|dues?)\b)/i,
  /\b(?:credit\s*card|cc)\s+bill\s+(?:payment|paid)\b/i,
  /\bpayment\b.{0,40}\breceived\b.{0,40}\b(?:card|cc)\b/i,
]

const PURCHASE_TEXT = /\b(?:spent|purchased?|using|withdrawn|txn of|transaction of)\b/i

export const isCardPaymentText = (text) => !!text && !PURCHASE_TEXT.test(text) && CARD_PAYMENT_TEXT.some(re => re.test(text))

// Words that name a card bill. A bare "card payment" is not enough: it usually means paying a shop by card.
const BILL_PHRASE = /\b(?:credit\s*card|cc)\s*(?:bill|payment|dues?|outstanding)\b|\bcard\s*(?:bill|dues?|outstanding)\b|\btowards\s+(?:your\s+|ur\s+|the\s+)?(?:(?!debit\b)[a-z]+\s+){0,2}?card\s+payment\b/i

// Signs that the money went to a shop, with a card as the means of paying.
const CARD_PURCHASE = [
  /\b(?:spent|purchased?)\b/i,
  /\bdebit\s*card\b(?!\s*(?:bill|dues?))/i,
  /\b(?:using|via|with|on|from|thru|through)\s+(?:your\s+|ur\s+|the\s+)?(?:(?!towards\b|for\b)[a-z]+\s+){0,3}?(?:credit\s*)?card\b(?!\s*(?:bill|payment|dues?|outstanding))/i,
  /\bcard\s*payment\b[^;]{0,40}?\bat\b/i,
]

// A bank's footer inviting you to pay or check a card bill says nothing about this payment.
const BILL_FOOTER = /\b(?:(?:pay|check|view|track|manage|clear|settle)\s+(?:all\s+)?(?:your|ur)|to\s+(?:pay|check|view|know)|pay\s+now)\b/i

// The dot in "Rs. 500" or "No. 12" does not end a sentence.
const SENTENCE_END = /(?<!\b(?:rs|no|ac|acct))[.!?;]\s+/i

const namesCardBill = (text) =>
  !CARD_PURCHASE.some(re => re.test(text)) &&
  text.split(SENTENCE_END).some(s => BILL_PHRASE.test(s) && !BILL_FOOTER.test(s))

// "Thank you for your payment" is also on shop receipts. It means a card bill only when the same
// message says the money went to your card.
const THANKS = /\bthank you for (?:your )?payment\b/i
const TO_YOUR_CARD = /\b(?:towards|to|for|into)\s+(?:your|ur)\s+(?:(?!(?:payment|debit|gift|loyalty|prepaid|metro|travel|sim|using|via|with|by|at|from|on)\b)[\w&-]+\s+){0,3}?(?:credit\s*card|card|cc)\b/i
// "on your card" is also how a purchase is worded, so it needs a credit card or a card number, and no shop ("at").
const ON_YOUR_CARD = /\b(?:on|against)\s+(?:your|ur)\s+(?:(?!(?:debit|gift|loyalty|prepaid|metro|travel|sim)\b)[\w&-]+\s+){0,3}?(?:credit\s*card\b|card\s+(?:ending\b|(?:no\.?\s*)?[x*]*\d{3,}))/i

const thanksForCardBill = (text) =>
  THANKS.test(text) && !PURCHASE_TEXT.test(text) &&
  text.split(SENTENCE_END).some(s =>
    !BILL_FOOTER.test(s) && (TO_YOUR_CARD.test(s) || (ON_YOUR_CARD.test(s) && !/\bat\b/i.test(text))))

export const looksLikeTransfer = (text) =>
  !!text && (isCardPaymentText(text) || namesCardBill(text) || thanksForCardBill(text) || TRANSFER_TEXT.some(re => re.test(text)))

const owner = (t) => t.account_id || t.card_id || null

export const TRANSFER_PAIR_WINDOW_MS = 12 * 60 * 60 * 1000

/**
 * Pair a debit from one of your accounts/cards with an equal credit into a different one
 * within 12 hours. Only rows nobody has judged yet (transfer == null) are considered.
 * Returns [{ debitId, creditId }].
 */
export const findTransferPairs = (txs, windowMs = TRANSFER_PAIR_WINDOW_MS) => {
  const pool = txs.filter(t => !t.is_deleted && !t.transfer && !t.kind && !t.pass_amount && owner(t)) // a chosen kind or an N10 link is already judged
  const debits = pool.filter(t => t.type === 'DEBIT').sort((a, b) => a.timestamp - b.timestamp)
  const credits = pool.filter(t => t.type === 'CREDIT')
  const used = new Set()
  const pairs = []
  for (const d of debits) {
    let best = null
    for (const c of credits) {
      if (used.has(c.id) || c.amount !== d.amount || owner(c) === owner(d)) continue
      const gap = Math.abs(c.timestamp - d.timestamp)
      if (gap <= windowMs && (!best || gap < best.gap)) best = { c, gap }
    }
    if (best) {
      used.add(best.c.id)
      pairs.push({ debitId: d.id, creditId: best.c.id })
    }
  }
  return pairs
}
