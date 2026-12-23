import { analyzeSms } from './RegexEngine'
import { smsExternalId } from '../utils/hash'
import { categorize } from './RuleEngine'
import { looksLikeTransfer, isCardBillReceiptText } from './TransferDetector'
import { matchAccount } from './AccountMatcher'
import { POCKET, CASH_MERCHANT, isCashWithdrawal, isCashReversal, isCashMove } from './CashPocket'
import { findDoubleMessage, extractRefs, SAME_REF_WINDOW_MS } from './DuplicateGuard'
import { homeCurrency } from '../regions'
import { ruleKindFor } from './MoneyKind'
import { suggestionFor, suggestionPatch } from './MerchantSuggest'

export const CARD_PAYMENT_NAME = 'Card bill payment'
export const DEDUPE_WINDOW_MS = 2 * 60 * 60 * 1000
export const REFUND_LINK_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
const MERGEABLE_SOURCES = ['MANUAL', 'VOICE']

/**
 * Pure planning step for SMS ingestion. Given raw messages and a snapshot of
 * existing state, decide which transactions to create and which to upgrade.
 * Keeping this free of database calls makes it unit-testable and lets the
 * caller commit everything in a single batch.
 *
 * ctx = { rules, accounts, cards, existing }
 *   existing: [{ id, external_id, amount, type, timestamp, source, merchant, ... }] (stored rows)
 * A message may carry via: 'LIVE' | 'INBOX' (how it reached the app).
 *
 * Cash withdrawals are drafted as transfers with to_account_id = POCKET (the caller picks the account).
 * A second message for a payment already seen is drafted too: hidden (is_deleted, dup_state MERGED)
 * on strong evidence, otherwise counted and flagged dup_state SUSPECT.
 *
 * Returns { creates: [draft], updates: [{ id, patch }], skipped: n, skippedDetails: [...] }
 * skippedDetails lists messages that mention money but were not turned into a transaction (with the
 * reason), so the user can review them. One-time codes and messages with no amount are not listed.
 * Drafts get a temporary `tempId` so refunds can reference debits created in the same batch.
 */
export const planIngest = (messages, ctx) => {
  const rules = ctx.rules || []
  const accounts = ctx.accounts || []
  const cards = ctx.cards || []
  const existing = [...(ctx.existing || [])]
  const seenExternal = new Set(existing.map(e => e.external_id).filter(Boolean))
  const mergedIds = new Set()

  const creates = []
  const updates = []
  let skipped = 0
  const skippedDetails = []
  let tempCounter = 0

  const sorted = [...messages].sort((a, b) => a.timestamp - b.timestamp)

  for (const msg of sorted) {
    const analysis = analyzeSms(msg.sender, msg.body, msg.timestamp, undefined, { shared: !!msg.shared, notification: !!msg.notification, merchantHint: msg.merchantHint || null })
    if (!analysis.tx) {
      skipped++
      if (analysis.amount && analysis.reject !== 'otp' && analysis.reject !== 'confirmation' && analysis.reject !== 'not_bank_sender') {
        skippedDetails.push({
          id: msg.shared ? smsExternalId('SHARED', 0, msg.body) : smsExternalId(msg.notification ? `notification:${msg.sender}` : msg.sender, msg.timestamp, msg.body),
          sender: msg.sender,
          timestamp: msg.timestamp,
          body: (msg.body || '').slice(0, 300),
          reason: analysis.reject,
          amount: analysis.amount,
          currency: analysis.currency,
        })
      }
      continue
    }
    const parsed = analysis.tx
    // A queued message is one delivery with its own arrival time. Without a bank reference, the same
    // wording again may be a second purchase, so its id includes that time (a retry still matches).
    const textId = parsed.external_id
    const ownDelivery = !!msg.queued && !extractRefs(parsed.raw_text).length
    if (ownDelivery) parsed.external_id = smsExternalId('QUEUED', msg.timestamp, msg.body)
    if (seenExternal.has(parsed.external_id)) { skipped++; continue }
    // Pasting or sharing a text that is already in (also from the queue) adds nothing.
    const sameText = msg.shared ? existing.filter(e => e.captured_via === 'SHARED' && e.raw_text === parsed.raw_text) : []
    if (!msg.queued && sameText.length) { skipped++; continue }
    // The other order: it may be the message the user already pasted, or a second purchase. Ask.
    const pasted = ownDelivery
      ? sameText.find(e => e.external_id === textId && !e.is_deleted && Math.abs(e.timestamp - msg.timestamp) <= SAME_REF_WINDOW_MS)
      : null

    const cat = categorize(parsed, rules)
    const via = msg.shared ? 'SHARED' : msg.via || null
    const withdrawal = isCashWithdrawal(parsed)
    const sender = msg.shared ? null : msg.sender // a shared text has no real sender
    // N21: the account or card this message belongs to, or neither when that is not clear.
    const link = matchAccount({ raw_text: parsed.raw_text, sms_sender: sender, type: parsed.type }, accounts, cards)
    const card = link && link.card_id ? { id: link.card_id } : null
    const account = link && link.account_id ? { id: link.account_id } : null

    const foreign = parsed.currency && parsed.currency !== homeCurrency() ? parsed.currency : null
    const found = findDoubleMessage({
      amount: parsed.amount, type: parsed.type, timestamp: parsed.timestamp, currency: foreign,
      merchant: cat.merchant, last4: parsed.last4, raw_text: parsed.raw_text, sms_sender: sender, captured_via: via, source: parsed.source, payment_mode: parsed.payment_mode,
    }, existing)
    const repeat = found || (pasted ? { level: 'SUSPECT', reason: 'CLOSE', target: pasted } : null)

    // Smart merge: a manual/voice entry for the same amount around the same time
    // is the same purchase. Upgrade it instead of creating a duplicate.
    // A cash payment has no bank message, and a withdrawal message only matches a hand-entered withdrawal.
    if (parsed.type === 'DEBIT' && !(repeat && repeat.level === 'SAME')) {
      const match = existing.find(e =>
        MERGEABLE_SOURCES.includes(e.source) &&
        !mergedIds.has(e.id) &&
        !e.is_deleted &&
        e.type === 'DEBIT' &&
        e.amount === parsed.amount &&
        (withdrawal ? !!e.to_account_id : !e.to_account_id && !isCashEntry(e, accounts)) &&
        Math.abs(e.timestamp - parsed.timestamp) <= DEDUPE_WINDOW_MS
      )
      if (match) {
        mergedIds.add(match.id)
        seenExternal.add(parsed.external_id)
        const patch = {
          source: msg.notification ? 'VERIFIED_NOTIFICATION' : 'VERIFIED_SMS',
          raw_text: parsed.raw_text,
          external_id: parsed.external_id,
          last4: parsed.last4,
          payment_mode: parsed.payment_mode,
          sms_sender: sender,
          captured_via: via,
        }
        if (!match.account_id && !match.card_id) {
          if (card) patch.card_id = card.id
          if (account) patch.account_id = account.id
          if (link) patch.link_source = 'AUTO'
        }
        if (repeat) Object.assign(patch, { dup_state: 'SUSPECT', dup_of: repeat.target.id })
        if (parsed.merchant !== 'Unknown Vendor') patch.merchant = cat.merchant
        // The merchant list only fills an entry on which no category or kind was chosen.
        if (!withdrawal && !match.category && !match.kind) {
          const known = sureMatch({
            ...match, ...patch, merchant: parsed.merchant !== 'Unknown Vendor' ? parsed.merchant : match.merchant,
            transfer: match.transfer || (looksLikeTransfer(`${parsed.merchant} ${parsed.raw_text}`) ? 'AUTO' : null),
            merchant_rule_id: cat.merchant_rule_id,
          }, rules)
          Object.assign(patch, known)
        }
        // What the user chose on the entry stays.
        if (cat.category && !match.category && !patch.category) {
          patch.category = cat.category
          if (cat.category_sub) patch.category_sub = cat.category_sub
        }
        const usual = !match.kind && !withdrawal ? ruleKindFor(cat.kind, match) : null
        if (usual) Object.assign(patch, { kind: usual, kind_source: 'RULE' })
        updates.push({ id: match.id, patch })
        Object.assign(match, patch) // later messages in this batch compare against the upgraded row
        continue
      }
    }

    const tempId = `tmp_${tempCounter++}`
    const draft = {
      tempId,
      amount: parsed.amount,
      merchant: cat.merchant,
      type: parsed.type,
      timestamp: parsed.timestamp,
      category: cat.category,
      source: parsed.source,
      raw_text: parsed.raw_text,
      external_id: parsed.external_id,
      needs_review: cat.needs_review,
      merchant_rule_id: cat.merchant_rule_id,
      last4: parsed.last4,
      payment_mode: parsed.payment_mode,
      currency: foreign,
      account_id: account ? account.id : null,
      card_id: card ? card.id : null,
      link_source: link ? 'AUTO' : null,
      linked_transaction_id: null,
      transfer: looksLikeTransfer(`${parsed.merchant} ${parsed.raw_text}`) ? 'AUTO' : null,
      to_account_id: null,
      sms_sender: sender,
      captured_via: via,
      is_deleted: false,
      dup_state: null,
      dup_of: null,
      category_sub: cat.category_sub,
      kind: null,
      kind_source: null,
    }
    // The payee's usual kind. Cash withdrawals and their reversals keep the cash rules.
    const usual = !withdrawal && !isCashReversal(parsed) ? ruleKindFor(cat.kind, draft) : null
    if (usual) Object.assign(draft, { kind: usual, kind_source: 'RULE' })
    // Then the merchant list, over the keyword guess. A payee that needs a name still needs one.
    Object.assign(draft, sureMatch(draft, rules))

    // The card's notice that your bill payment arrived: there is nobody to name, so do not ask.
    if (parsed.type === 'CREDIT' && draft.transfer === 'AUTO' && isCardBillReceiptText(parsed.raw_text) && !cat.merchant_rule_id) {
      if (parsed.merchant === 'Unknown Vendor') draft.merchant = CARD_PAYMENT_NAME
      draft.needs_review = false
    }

    if (withdrawal) {
      draft.transfer = 'AUTO'
      draft.to_account_id = foreign ? null : POCKET // foreign cash is not home-currency cash
      if (!cat.merchant_rule_id) draft.merchant = CASH_MERCHANT
      draft.needs_review = false
    }

    if (parsed.type === 'REFUND') {
      const reversal = isCashReversal(parsed)
      // Only a cash reversal may point at a withdrawal; a shop refund never does.
      const pool = [...existing.filter(e => !e.id.startsWith('tmp_')), ...creates.map(d => ({ ...d, id: d.tempId }))]
      const original = reversal
        ? findRefundTarget({ ...draft, merchant: null }, pool.filter(e => isCashWithdrawal(e) || (e.type === 'DEBIT' && isCashMove(e))))
        : findRefundTarget(draft, pool.filter(e => !isCashMove(e)))
      if (reversal && (!original || isCashMove(original))) {
        // Cash going back to the bank is not negative spending.
        draft.transfer = 'AUTO'
        draft.to_account_id = original && !foreign ? original.to_account_id : null
        draft.needs_review = false
      }
      if (original) {
        draft.linked_transaction_id = original.id || original.tempId
        if (!draft.category) {
          draft.category = original.category || null
          draft.category_sub = original.category_sub || null
        }
        draft.account_id = draft.account_id || original.account_id || null
        draft.card_id = draft.card_id || original.card_id || null
      }
    }

    if (repeat) {
      draft.dup_of = repeat.target.id
      if (repeat.level === 'SAME') {
        draft.dup_state = 'MERGED'
        draft.is_deleted = true
        draft.needs_review = false
        fillBlanks(repeat.target, draft, creates, updates)
      } else {
        draft.dup_state = 'SUSPECT'
      }
    }

    seenExternal.add(parsed.external_id)
    creates.push(draft)
    existing.push({ ...draft, id: tempId })
  }

  return { creates, updates, skipped, skippedDetails }
}

/** What the merchant list is sure of for a payment being captured. Suggestions are not applied. */
const sureMatch = (row, rules) => {
  const found = suggestionFor(row, { rules })
  return found && found.confidence === 'sure' ? suggestionPatch(found, 'LIST') : {}
}

const isCashEntry = (t, accounts) =>
  t.payment_mode === 'CASH' || accounts.some(a => a.id === t.account_id && a.type === 'CASH')

/** When a second message is hidden, keep what only it knew: the payee and which account or card paid. */
const fillBlanks = (target, extra, creates, updates) => {
  if (target.is_deleted) return
  const patch = {}
  const unnamed = !target.merchant || target.merchant === 'Unknown Vendor'
  if (unnamed && extra.merchant && extra.merchant !== 'Unknown Vendor') {
    patch.merchant = extra.merchant
    patch.needs_review = false
    if (!target.category && extra.category) {
      patch.category = extra.category
      if (extra.category_sub) patch.category_sub = extra.category_sub
    }
  }
  if (!target.account_id && !target.card_id) {
    if (extra.card_id) patch.card_id = extra.card_id
    if (extra.account_id) patch.account_id = extra.account_id
  }
  if (!target.last4 && extra.last4) patch.last4 = extra.last4
  if (!Object.keys(patch).length) return
  Object.assign(target, patch)
  const draft = creates.find(d => d.tempId === target.id)
  if (draft) Object.assign(draft, patch)
  else updates.push({ id: target.id, patch })
}

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Find the most recent earlier DEBIT that a refund most plausibly reverses:
 * same merchant (when both known) and an amount no smaller than the refund,
 * within 30 days. Falls back to an exact-amount match for unknown merchants.
 */
export const findRefundTarget = (refund, existing, drafts = []) => {
  const pool = [...existing, ...drafts.map(d => ({ ...d, id: d.tempId }))]
  const unknown = !refund.merchant || refund.merchant === 'Unknown Vendor'
  const candidates = pool
    .filter(t =>
      t.type === 'DEBIT' &&
      !t.is_deleted &&
      t.timestamp <= refund.timestamp &&
      refund.timestamp - t.timestamp <= REFUND_LINK_WINDOW_MS &&
      t.amount >= refund.amount
    )
    .filter(t => {
      if (unknown) return t.amount === refund.amount
      const a = norm(t.merchant)
      const b = norm(refund.merchant)
      return a && b && (a.includes(b) || b.includes(a))
    })
    .sort((x, y) => y.timestamp - x.timestamp)
  return candidates[0] || null
}
