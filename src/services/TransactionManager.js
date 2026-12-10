import { Q } from '@nozbe/watermelondb'
import { database } from '../db'
import { planIngest, REFUND_LINK_WINDOW_MS, DEDUPE_WINDOW_MS } from './IngestPlanner'
import { POCKET, pocketAccount } from './CashPocket'
import { preparePocket, setCashPocket } from '../data/cash'
import { getSettings } from './Settings'

const BATCH_SIZE = 400

const lightweight = (m) => ({
  id: m.id,
  external_id: m.external_id,
  amount: m.amount,
  type: m.type,
  timestamp: m.timestamp,
  source: m.source,
  merchant: m.merchant,
  category: m.category,
  is_deleted: m.is_deleted,
  account_id: m.account_id,
  card_id: m.card_id,
  currency: m.currency,
  raw_text: m.raw_text,
  last4: m.last4,
  payment_mode: m.payment_mode,
  transfer: m.transfer,
  to_account_id: m.to_account_id,
  dup_state: m.dup_state,
  dup_of: m.dup_of,
  sms_sender: m.sms_sender,
  captured_via: m.captured_via,
  link_source: m.link_source,
  kind: m.kind,
  kind_source: m.kind_source,
  category_sub: m.category_sub,
})

/**
 * Parse, dedupe, categorise and persist a set of raw SMS in one go.
 * Used for live messages (batch of one), the onboarding import and the daily audit.
 *
 * Soft-deleted rows are loaded too: they keep their external_id, so a message the
 * user deleted is never resurrected by a later re-import.
 */
export const ingestMessages = async (messages, { onProgress, via = null } = {}) => {
  if (!messages.length) return { created: 0, merged: 0, duplicates: 0, suspected: 0, skipped: 0, needsReview: [], createdTx: [], skippedDetails: [] }

  const minTs = Math.min(...messages.map(m => m.timestamp))
  const maxTs = Math.max(...messages.map(m => m.timestamp))
  const txCol = database.collections.get('transactions')

  const [rules, accounts, cards, existingModels] = await Promise.all([
    database.collections.get('merchant_rules').query().fetch(),
    database.collections.get('accounts').query().fetch(),
    database.collections.get('credit_cards').query().fetch(),
    txCol.query(Q.where('timestamp', Q.between(minTs - REFUND_LINK_WINDOW_MS - DEDUPE_WINDOW_MS, maxTs + DEDUPE_WINDOW_MS))).fetch(),
  ])
  const modelById = new Map(existingModels.map(m => [m.id, m]))

  const plan = planIngest(via ? messages.map(m => ({ ...m, via })) : messages, {
    rules: rules.map(r => ({ id: r.id, pattern: r.pattern, mapped_merchant: r.mapped_merchant, category: r.category, category_sub: r.category_sub, kind: r.kind })),
    accounts: accounts.map(a => ({ id: a.id, last4: a.last4, type: a.type, name: a.name, bank: a.bank, aliases: a.aliases, card_digits: a.card_digits })),
    cards: cards.map(c => ({ id: c.id, last4: c.last4, name: c.name, bank: c.bank, aliases: c.aliases })),
    existing: existingModels.map(lightweight),
  })

  const now = Date.now()
  const idByTemp = new Map()
  const ops = []

  // The cash pocket is created in the same batch as the first withdrawal that needs it. Only a
  // message that just arrived adds to a new pocket: cash from older history was spent long ago.
  const cashDrafts = plan.creates.filter(d => d.to_account_id === POCKET && !d.is_deleted)
  let pocketId = null
  let newPocket = null
  if (plan.creates.some(d => d.to_account_id === POCKET)) {
    const current = pocketAccount(accounts, (await getSettings()).cashPocketId)
    if (current) {
      pocketId = current.id
    } else if (cashDrafts.length) {
      const fresh = cashDrafts.filter(d => d.captured_via === 'LIVE' || d.captured_via === 'SHARED')
      newPocket = preparePocket(fresh.length ? Math.min(...fresh.map(d => d.timestamp)) - 1 : now)
      pocketId = newPocket.id
      ops.push(newPocket)
    }
  }
  const resolve = (id) => idByTemp.get(id) || id

  for (const d of plan.creates) {
    ops.push(txCol.prepareCreate(r => {
      idByTemp.set(d.tempId, r.id)
      r.amount = d.amount
      r.merchant = d.merchant
      r.type = d.type
      r.timestamp = d.timestamp
      r.category = d.category
      r.source = d.source
      r.raw_text = d.raw_text
      r.external_id = d.external_id
      r.needs_review = d.needs_review
      r.is_deleted = d.is_deleted
      r.to_account_id = d.to_account_id === POCKET ? pocketId : d.to_account_id
      r.dup_state = d.dup_state
      r.dup_of = resolve(d.dup_of)
      r.sms_sender = d.sms_sender
      r.captured_via = d.captured_via
      r.account_id = d.account_id
      r.card_id = d.card_id
      r.link_source = d.link_source
      r.last4 = d.last4
      r.payment_mode = d.payment_mode
      r.merchant_rule_id = d.merchant_rule_id
      r.linked_transaction_id = idByTemp.get(d.linked_transaction_id) || d.linked_transaction_id
      r.transfer = d.transfer
      r.currency = d.currency
      r.category_sub = d.category_sub
      r.kind = d.kind
      r.kind_source = d.kind_source
      r.created_at = now
      r.updated_at = now
    }))
  }

  // WatermelonDB allows one prepared update per record, so patches for the same row are joined.
  const patches = new Map()
  for (const u of plan.updates) patches.set(u.id, { ...patches.get(u.id), ...u.patch })

  for (const u of [...patches].map(([id, patch]) => ({ id, patch }))) {
    const model = modelById.get(u.id)
    if (!model) continue
    ops.push(model.prepareUpdate(r => {
      Object.assign(r, u.patch)
      r.updated_at = now
    }))
  }

  await database.write(async () => {
    for (let i = 0; i < ops.length; i += BATCH_SIZE) {
      await database.batch(...ops.slice(i, i + BATCH_SIZE))
      if (onProgress) onProgress(Math.min(i + BATCH_SIZE, ops.length), ops.length)
    }
  })

  // Outside the database write: if this is lost, the oldest cash account is the pocket anyway.
  if (newPocket) await setCashPocket(pocketId)

  const counted = plan.creates.filter(d => !d.is_deleted)
  const createdTx = counted.map(d => ({
    id: idByTemp.get(d.tempId), amount: d.amount, type: d.type, merchant: d.merchant,
    category: d.category, timestamp: d.timestamp, transfer: d.transfer, kind: d.kind,
  }))
  const needsReview = counted
    .filter(d => d.needs_review)
    .map(d => ({ id: idByTemp.get(d.tempId), amount: d.amount, type: d.type, payment_mode: d.payment_mode }))

  return {
    created: counted.length,
    merged: plan.updates.filter(u => u.patch.source === 'VERIFIED_SMS' || u.patch.source === 'VERIFIED_NOTIFICATION').length,
    duplicates: plan.creates.length - counted.length,
    suspected: counted.filter(d => d.dup_state === 'SUSPECT').length,
    skipped: plan.skipped,
    needsReview,
    createdTx,
    skippedDetails: plan.skippedDetails,
  }
}

/** Live path: one message from the broadcast receiver. */
export const processIncomingSms = (sender, body, timestamp) =>
  ingestMessages([{ sender, body, timestamp }], { via: 'LIVE' })
