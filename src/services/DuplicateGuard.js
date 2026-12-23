// Double-message guard (N7): two different messages for one payment. Hiding a message needs strong
// evidence; anything weaker is only flagged, so a real repeat purchase is never dropped silently.

const MINUTE = 60 * 1000

export const SAME_REF_WINDOW_MS = 120 * MINUTE
/** One text can be seen with two clocks: when it was sent (live) and when it was received (inbox). */
export const REDELIVERY_WINDOW_MS = 2 * MINUTE
export const SUSPECT_WINDOW_MS = 10 * MINUTE
const CROSS_SENDER_WINDOW_MS = 3 * MINUTE
// A bank transfer (NEFT, IMPS, RTGS) is often told twice: by the payment service ("You have paid Rs 3640 using InstaBIZ through NEFT")
// and by the bank's own debit alert ("Acc XX042 debited Rs. 3,640.00 ... NEFT"). The two carry different references,
// or only one has any, so the references cannot match them.
export const TRANSFER_WINDOW_MS = 10 * MINUTE
const TRANSFER_MODES = new Set(['NEFT', 'IMPS', 'RTGS'])
const TAIL = /(?:a\/c|\bacc?t?\b|\baccount\b)[^0-9]{0,18}?(\d{3,4})\b/i

/** The last digits of the account a message names (3 or 4): from the stored ending, else from the text. */
const accountTail = (t) => {
  const digits = t.last4 || ((t.raw_text || '').match(TAIL) || [])[1] || ''
  return digits.length >= 3 ? digits.slice(-3) : ''
}

const SMS_SOURCES = ['SMS', 'VERIFIED_SMS', 'NOTIFICATION', 'VERIFIED_NOTIFICATION']
// One payment may be told by a bank text and by an app notification a moment apart.
const CROSS_SOURCE_WINDOW_MS = 3 * MINUTE
const fromNotification = (t) => t.source === 'NOTIFICATION' || t.source === 'VERIFIED_NOTIFICATION'

const REF = /(?<![a-z])(?:upi\s*(?:ref(?:erence)?)?|ref(?:erence)?|refno|rrn|utr|txn\s*(?:id|ref)|transaction\s*(?:id|reference))(?![a-z])\.?\s*(?:(?:no|number|id)(?![a-z])\.?)?\s*[:#/-]?\s*([a-z0-9]{9,30})/gi
// References that stay the same from one payment to the next.
const STANDING_REF = /\b(?:mandate|customer|cust|loan|folio|policy|consumer|subscriber|account)\W{0,3}$/i

/** Bank reference numbers (UPI reference, RRN, UTR, transaction id) found in a message. */
export const extractRefs = (text) => {
  const out = []
  for (const m of (text || '').matchAll(REF)) {
    const ref = m[1].toUpperCase()
    if ((ref.match(/\d/g) || []).length < 9) continue
    if (STANDING_REF.test(text.slice(Math.max(0, m.index - 14), m.index))) continue
    out.push(ref)
  }
  return out
}

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const known = (m) => (m && m !== 'Unknown Vendor' ? norm(m) : '')

const merchantsCompatible = (a, b) => {
  const x = known(a.merchant)
  const y = known(b.merchant)
  if (!x || !y) return true
  return x.includes(y) || y.includes(x)
}

export const isSmsRow = (t) => SMS_SOURCES.includes(t.source) && !!t.raw_text

/**
 * Compare two captured messages.
 *   { level: 'SAME', reason: 'REF' | 'REDELIVERY' }  strong: one payment
 *   { level: 'SUSPECT', reason: 'REF' | 'CLOSE' }    possible: ask the user
 *   null                                            two payments
 */
export const compareMessages = (a, b) => {
  if (a.amount !== b.amount || a.type !== b.type || (a.currency || null) !== (b.currency || null)) return null
  const gap = Math.abs(a.timestamp - b.timestamp)
  if (gap > SAME_REF_WINDOW_MS) return null
  const bothLast4 = !!(a.last4 && b.last4)
  const last4Clash = bothLast4 && a.last4 !== b.last4
  const refsA = extractRefs(a.raw_text)
  const refsB = extractRefs(b.raw_text)
  const sameSender = !!a.sms_sender && a.sms_sender === b.sms_sender
  if (refsA.some(r => refsB.includes(r))) return { level: last4Clash ? 'SUSPECT' : 'SAME', reason: 'REF' }

  // Two debit texts for one bank transfer: same amount, same rail, same account ending, a few minutes apart.
  if (a.type === 'DEBIT' && TRANSFER_MODES.has(a.payment_mode) && a.payment_mode === b.payment_mode && gap <= TRANSFER_WINDOW_MS && !last4Clash) {
    const x = accountTail(a), y = accountTail(b)
    const bothHaveRefs = refsA.length > 0 && refsB.length > 0 // two different references: two transfers
    if (x && x === y && !bothHaveRefs) return { level: 'SAME', reason: 'TRANSFER' }
  }

  const paths = [a.captured_via, b.captured_via]
  if (sameSender && a.raw_text === b.raw_text && gap <= REDELIVERY_WINDOW_MS && paths.includes('LIVE') && paths.includes('INBOX')) {
    return { level: 'SAME', reason: 'REDELIVERY' }
  }

  // A notification and a bank text for one payment: same amount, a few minutes apart, payee not contradicting.
  // Two notifications (or two texts) never merge without a reference: they may be two purchases.
  if (fromNotification(a) !== fromNotification(b) && gap <= CROSS_SOURCE_WINDOW_MS && !last4Clash && merchantsCompatible(a, b)) {
    return { level: 'SAME', reason: 'CROSS_SOURCE' }
  }

  if (gap > SUSPECT_WINDOW_MS || last4Clash) return null
  // One sender giving two different references is reporting two payments.
  if (sameSender && refsA.length && refsB.length) return null
  const sameInstrument = bothLast4 && !sameSender && gap <= CROSS_SENDER_WINDOW_MS
  if (!merchantsCompatible(a, b) && !sameInstrument) return null
  return { level: 'SUSPECT', reason: 'CLOSE' }
}

/** One stored copy of a text pairs with only one second copy (read by the other path). */
const redeliveryUsed = (row, rows) =>
  rows.some(o => {
    if (o.id === row.id || o.raw_text !== row.raw_text) return false
    if (![row.captured_via, o.captured_via].includes('LIVE') || ![row.captured_via, o.captured_via].includes('INBOX')) return false
    return (o.dup_of === row.id && o.dup_state !== 'SUSPECT') || (row.dup_of === o.id && row.dup_state !== 'SUSPECT')
  })

/** A notification/text pair already belongs together, so a third copy is another payment. */
const crossPairUsed = (row, rows) =>
  rows.some(o => o.id !== row.id && fromNotification(o) !== fromNotification(row) &&
    ((o.dup_of === row.id && o.dup_state === 'MERGED') || (row.dup_of === o.id && row.dup_state === 'MERGED')))

/**
 * What a new message repeats among stored rows: { level, reason, target } or null.
 * `target` is the payment to point at. Weak matches only point at payments that are still counted.
 */
export const findDoubleMessage = (draft, rows) => {
  let best = null
  for (const row of rows) {
    if (!isSmsRow(row)) continue
    let hit = compareMessages(draft, row)
    if (!hit) continue
    // This copy already has its pair, so another one may well be a second purchase.
    if (hit.reason === 'REDELIVERY' && redeliveryUsed(row, rows)) hit = { level: 'SUSPECT', reason: 'CLOSE' }
    if (hit.reason === 'CROSS_SOURCE' && crossPairUsed(row, rows)) hit = { level: 'SUSPECT', reason: 'CLOSE' }
    // A redelivered text belongs to the exact copy it came from; other matches follow the kept payment.
    const kept = row.dup_state === 'MERGED' && rows.find(r => r.id === row.dup_of)
    const target = hit.reason === 'REDELIVERY' ? row : kept || row
    if (hit.level === 'SUSPECT' && target.is_deleted) continue
    const rank = (hit.level === 'SAME' ? 2 : 0) + (target.is_deleted ? 0 : 1)
    const distance = Math.abs(row.timestamp - draft.timestamp)
    if (!best || rank > best.rank || (rank === best.rank && distance < best.distance)) {
      best = { level: hit.level, reason: hit.reason, target, rank, distance }
    }
  }
  return best && { level: best.level, reason: best.reason, target: best.target }
}

/**
 * Pairs among stored payments that look like one payment, for the user to review. Rows already
 * judged are left out. Returns [{ duplicateId, originalId, strong }].
 */
export const findStoredDuplicates = (txs) => {
  const rows = txs.filter(t => !t.is_deleted && !t.dup_state && isSmsRow(t)).sort((a, b) => a.timestamp - b.timestamp)
  const used = new Set()
  const out = []
  for (let i = 1; i < rows.length; i++) {
    if (used.has(rows[i].id)) continue
    let best = null
    for (let j = i - 1; j >= 0 && rows[i].timestamp - rows[j].timestamp <= SAME_REF_WINDOW_MS; j--) {
      if (used.has(rows[j].id)) continue
      const hit = compareMessages(rows[i], rows[j])
      if (hit && (!best || (hit.level === 'SAME' && !best.strong))) best = { row: rows[j], strong: hit.level === 'SAME' }
    }
    if (!best) continue
    used.add(best.row.id)
    used.add(rows[i].id)
    out.push({ duplicateId: rows[i].id, originalId: best.row.id, strong: best.strong })
  }
  return out
}
