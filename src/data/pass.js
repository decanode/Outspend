// N10 reads and writes. Every change is followed, inside the same writer, by syncing the derived
// values (pass_amount, netted interest and write-off rows). The only column ever changed on a real
// payment is pass_amount. Screens call afterChange() after any write here.
import { database } from '../db'
import { col, toPlain, watch } from './util'
import { categoryValue, CATEGORY_ID } from '../constants/categories'
import { KIND, PASS_SOURCE, isPassRow, roundMoney } from '../services/MoneyKind'
import {
  ROLE, planPass, passSummaries, handRowFields, linkProblem, availableToLink, handMatches, suggestLegs,
} from '../services/PassThrough'

const RECORD_FIELDS = ['title', 'person', 'lender', 'lender_card_id', 'in_card_dues', 'return_date', 'repay_date']

const records = () => col('pass_records')
const legsCol = () => col('pass_legs')
const txsCol = () => col('transactions')

/** N19: a payment linked to one of the user's own loans is not also passing through. */
const isLoanPayment = async (txId) =>
  (await col('loan_payments').query().fetch()).some(p => p.transaction_id === txId)

export const observePassRecords = () => watch(records().query())
export const observePassLegs = () => watch(legsCol().query())

const load = async () => {
  const [r, l, t] = await Promise.all([records().query().fetch(), legsCol().query().fetch(), txsCol().query().fetch()])
  return { recordModels: r, legModels: l, txModels: t, records: r.map(toPlain), legs: l.map(toPlain), txs: t.map(toPlain) }
}

/** Everything the screens need: { records, legs, txs (all rows, deleted too), summaries }. */
export const fetchPass = async () => {
  const s = await load()
  return { records: s.records, legs: s.legs, txs: s.txs, summaries: passSummaries(s.records, s.legs, s.txs) }
}

/** Record summaries only; cheap when there are no records (for balances and reminders). */
export const fetchPassSummaries = async () =>
  (await records().query().fetchCount()) ? (await fetchPass()).summaries : []

const stamp = (r, fields) => { Object.assign(r, fields); r.updated_at = Date.now() }

const newRow = (fields) => txsCol().prepareCreate(r => {
  const now = Date.now()
  Object.assign(r, {
    category: null, raw_text: null, external_id: null, needs_review: false, is_deleted: false,
    account_id: null, card_id: null, transfer: null, currency: null, kind_source: 'USER',
    created_at: now, updated_at: now,
  }, fields)
})

/** Must run inside database.write(). Writes only what differs, so running it again does nothing. */
const syncInWriter = async () => {
  const s = await load()
  const plan = planPass({ records: s.records, legs: s.legs, txs: s.txs })
  const ops = []
  const rowsByKey = new Map()
  const handIds = new Set()
  for (const model of s.txModels) {
    if (model.source === PASS_SOURCE.NET) {
      // A second row for one key (should not happen) is removed.
      if (rowsByKey.has(model.external_id)) ops.push(model.prepareDestroyPermanently())
      else rowsByKey.set(model.external_id, model)
    } else if (model.source === PASS_SOURCE.HAND) {
      const leg = plan.handRows.get(model.id)
      if (!leg) { ops.push(model.prepareDestroyPermanently()); continue }
      handIds.add(model.id)
      const record = s.records.find(r => r.id === leg.record_id)
      const want = handRowFields(record, leg)
      const diff = Object.keys(want).filter(k => model[k] !== want[k])
      if (diff.length) ops.push(model.prepareUpdate(r => stamp(r, Object.fromEntries(diff.map(k => [k, want[k]])))))
    } else if (plan.passAmounts.has(model.id)) {
      const value = plan.passAmounts.get(model.id)
      if ((model.pass_amount || null) !== value) ops.push(model.prepareUpdate(r => { r.pass_amount = value }))
    }
  }
  for (const row of plan.rows) {
    const model = rowsByKey.get(row.key)
    rowsByKey.delete(row.key)
    const want = {
      type: row.type, amount: row.amount, timestamp: row.timestamp, merchant: row.title, is_deleted: false,
      kind: row.type === 'DEBIT' ? KIND.SPEND : KIND.INCOME,
    }
    if (!model) {
      const category = row.type !== 'DEBIT' ? null : categoryValue(row.interest ? CATEGORY_ID.FEES : CATEGORY_ID.OTHER)
      ops.push(newRow({ ...want, category, source: PASS_SOURCE.NET, external_id: row.key }))
    } else {
      const diff = Object.keys(want).filter(k => model[k] !== want[k])
      if (diff.length) ops.push(model.prepareUpdate(r => stamp(r, Object.fromEntries(diff.map(k => [k, want[k]])))))
    }
  }
  for (const orphan of rowsByKey.values()) ops.push(orphan.prepareDestroyPermanently())
  if (ops.length) await database.batch(ops)
  return ops.length
}

/**
 * Bring pass_amount and the counted rows in line with the records and the payments as they are now
 * (a payment may have been deleted, restored, merged, split or edited). Returns the number of writes.
 */
export const syncPass = async () => {
  const [count, marked] = await Promise.all([
    records().query().fetchCount(),
    txsCol().query().fetch().then(rows => rows.some(r => r.pass_amount > 0 || isPassRow(r))),
  ])
  if (!count && !marked) return 0
  return database.write(syncInWriter)
}

const fail = (reason) => ({ ok: false, reason })

/** One writer for check + change + sync, so two links can never both take the same money. */
const change = (fn) => database.write(async () => {
  const result = await fn(await load())
  if (result.ok) await syncInWriter()
  return result
})

const cleanRecord = (fields) => {
  const out = {}
  for (const k of RECORD_FIELDS) {
    if (fields[k] === undefined) continue
    out[k] = typeof fields[k] === 'string' ? fields[k].trim() || null : fields[k]
  }
  return out
}

/** fields: title (required), person, lender, lender_card_id, in_card_dues, return_date, repay_date. */
export const createRecord = (fields) => change(async () => {
  const clean = cleanRecord(fields)
  if (!clean.title) return fail('title')
  const now = Date.now()
  const model = records().prepareCreate(r => { Object.assign(r, clean, { reopened: false, created_at: now, updated_at: now }) })
  await database.batch(model)
  return { ok: true, id: model.id }
})

const withRecord = (id, fn) => change(async (state) => {
  const model = state.recordModels.find(r => r.id === id)
  if (!model) return fail('missing')
  const summary = passSummaries(state.records, state.legs, state.txs).find(x => x.id === id)
  return fn(model, summary, state)
})

const patch = async (model, fields) => {
  await database.batch(model.prepareUpdate(r => stamp(r, fields)))
  return { ok: true }
}

export const updateRecord = (id, fields) => withRecord(id, (model) => {
  const clean = cleanRecord(fields)
  if (clean.title === null) return fail('title')
  return patch(model, clean)
})

/** Removes the record and its legs; every payment counts again exactly as before. */
export const deleteRecord = (id) => withRecord(id, async (model, summary, state) => {
  const legs = state.legModels.filter(l => l.record_id === id)
  await database.batch(...legs.map(l => l.prepareDestroyPermanently()), model.prepareDestroyPermanently())
  return { ok: true }
})

export const reopenRecord = (id) => withRecord(id, (model, summary) =>
  summary.closed ? patch(model, { reopened: true }) : fail('not_closed'))

export const closeRecord = (id) => withRecord(id, (model, summary) =>
  summary.balanced ? patch(model, { reopened: false }) : fail('not_balanced'))

/** Write off all the person still owes: it counts as spending, dated now. The lender debt stays. */
export const writeOff = (id, now = Date.now()) => withRecord(id, (model, summary) => {
  if (model.written_off > 0) return fail('already_written_off')
  if (!(summary.personOwes > 0)) return fail('nothing_owed')
  return patch(model, { written_off: summary.personOwes, written_off_at: now, reopened: false })
})

export const undoWriteOff = (id) => withRecord(id, (model) =>
  patch(model, { written_off: null, written_off_at: null, reopened: false }))

const amountsOk = (principal, extra) =>
  Number.isFinite(principal) && Number.isFinite(extra) && principal >= 0 && extra >= 0 && roundMoney(principal + extra) > 0

/**
 * Add a leg, only after the user confirmed it.
 * Payment leg: { role, transactionId, principal, extra }.
 * Hand leg: { role, principal, extra, timestamp, accountId } (accountId optional: that account's
 * balance then moves).
 * Fails with 'role' | 'amount' | a linkProblem() reason | 'too_big' (more than is left of the payment).
 */
export const addLeg = (recordId, { role, transactionId = null, principal = 0, extra = 0, timestamp = Date.now(), accountId = null }) =>
  withRecord(recordId, async (record, summary, state) => {
    if (!ROLE[role]) return fail('role')
    if (!amountsOk(principal, extra)) return fail('amount')
    const total = roundMoney(principal + extra)
    if (transactionId) {
      const tx = state.txs.find(t => t.id === transactionId)
      const problem = linkProblem(tx, role)
      if (problem) return fail(problem)
      if (await isLoanPayment(transactionId)) return fail('loan_payment')
      if (total > availableToLink(transactionId, state.legs, state.txs, role) + 0.0005) return fail('too_big')
    }
    const base = {
      record_id: recordId, role, principal, extra, transaction_id: transactionId,
      timestamp: transactionId ? state.txs.find(t => t.id === transactionId).timestamp : timestamp,
      is_hand: !transactionId,
    }
    const ops = []
    let mirrorId = null
    if (!transactionId && accountId) {
      const account = await col('accounts').query().fetch().then(rows => rows.find(a => a.id === accountId))
      if (!account) return fail('account')
      const mirror = newRow({ ...handRowFields(toPlain(record), base), account_id: accountId })
      mirrorId = mirror.id
      ops.push(mirror)
    }
    const leg = legsCol().prepareCreate(l => { Object.assign(l, base, { mirror_id: mirrorId, created_at: Date.now() }) })
    ops.push(leg, record.prepareUpdate(r => stamp(r, { reopened: false })))
    await database.batch(ops)
    return { ok: true, id: leg.id }
  })

const withLeg = (legId, fn) => change(async (state) => {
  const model = state.legModels.find(l => l.id === legId)
  if (!model) return fail('missing')
  return fn(model, state, state.recordModels.find(r => r.id === model.record_id))
})

const unlock = (record) => (record ? [record.prepareUpdate(r => stamp(r, { reopened: false }))] : [])

export const updateLeg = (legId, { principal, extra }) => withLeg(legId, async (model, state, record) => {
  const p = principal === undefined ? model.principal : principal
  const x = extra === undefined ? model.extra : extra
  if (!amountsOk(p, x)) return fail('amount')
  if (!model.is_hand) {
    const leg = passSummaries(state.records, state.legs, state.txs).flatMap(s => s.legs).find(l => l.id === legId)
    if (!leg || !leg.txId) return fail('missing')
    if (roundMoney(p + x) > availableToLink(leg.txId, state.legs, state.txs, model.role, legId) + 0.0005) return fail('too_big')
  }
  await database.batch(model.prepareUpdate(l => { l.principal = p; l.extra = x }), ...unlock(record))
  return { ok: true }
})

/** Unlink (or delete a hand entry): the payment counts again exactly as before. */
export const removeLeg = (legId) => withLeg(legId, async (model, state, record) => {
  await database.batch(model.prepareDestroyPermanently(), ...unlock(record))
  return { ok: true }
})

/** "Yes, same money": the hand entry becomes this payment, and its own balance row goes. */
export const replaceHandLeg = (legId, transactionId) => withLeg(legId, async (model, state, record) => {
  if (!model.is_hand) return fail('missing')
  const match = handMatches(state.legs, state.txs).find(m => m.legId === legId && m.t.id === transactionId)
  if (!match) return fail('no_match')
  if (await isLoanPayment(transactionId)) return fail('loan_payment')
  const mirror = state.txModels.find(t => t.id === model.mirror_id)
  await database.batch(
    model.prepareUpdate(l => {
      l.transaction_id = transactionId
      l.timestamp = match.t.timestamp
      l.is_hand = false
      l.mirror_id = null
    }),
    ...(mirror ? [mirror.prepareDestroyPermanently()] : []),
    ...unlock(record)
  )
  return { ok: true }
})

/** "No, two different payments": do not ask about this pair again. */
export const rejectHandMatch = (legId, transactionId) => withLeg(legId, async (model) => {
  const list = [...new Set([...(model.not_same || '').split(',').filter(Boolean), transactionId])]
  await database.batch(model.prepareUpdate(l => { l.not_same = list.join(',') }))
  return { ok: true }
})

export const listHandMatches = async () => {
  const s = await load()
  return s.legs.some(l => l.is_hand) ? handMatches(s.legs, s.txs) : []
}

export const listLegSuggestions = async (recordId, role) => {
  const s = await fetchPass()
  const summary = s.summaries.find(x => x.id === recordId)
  return summary ? suggestLegs(summary, role, s.legs, s.txs) : []
}

/** How much of a payment can still be linked in this role (0 = not linkable). */
export const linkableAmount = async (transactionId, role = null) => {
  const s = await load()
  return availableToLink(transactionId, s.legs, s.txs, role)
}
