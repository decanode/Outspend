// N10 money passing through: all rules, pure. Records and legs are plain objects; data/pass.js
// stores what planPass() works out. Nothing here links anything: it only calculates and suggests.
import { isForeignCurrency } from '../regions'
import { KIND, PASS_SOURCE, effectiveKind, isPassRow, ownAmount, statedGain, roundMoney as round } from './MoneyKind'
import { dayNumber } from './DayMath'

export const ROLE = Object.freeze({ BORROWED: 'BORROWED', LENT: 'LENT', RETURNED: 'RETURNED', REPAID: 'REPAID' })
const IN_ROLES = [ROLE.BORROWED, ROLE.RETURNED]
export const isInRole = (role) => IN_ROLES.includes(role)

export const HAND_MATCH_DAYS = 3
export const DUE_SOON_DAYS = 7
export const SUGGEST_DAYS = 60
export const REMINDER_PREFIX = 'pass_'
const REMINDER_HOUR = 9
const DAY = 86400000
const EPS = 0.0005

export const netRowKey = (recordId) => `pass_net_${recordId}`
export const writeOffRowKey = (recordId) => `pass_off_${recordId}`

export const legTotal = (leg) => round((leg.principal || 0) + (leg.extra || 0))

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Why a payment cannot be a leg of this role, or null:
 * 'missing' | 'deleted' | 'foreign' (another currency is kept out) | 'direction' | 'cash_move'
 * (a cash withdrawal only moves your own money; link the cash payment instead).
 */
export const linkProblem = (tx, role) => {
  if (!tx || isPassRow(tx)) return 'missing'
  if (tx.is_deleted) return 'deleted'
  if (isForeignCurrency(tx)) return 'foreign'
  if (isInRole(role) ? tx.type === 'DEBIT' : tx.type !== 'DEBIT') return 'direction'
  if (effectiveKind(tx) === KIND.CASH) return 'cash_move'
  if (effectiveKind(tx) === KIND.LOAN_IN) return 'loan_received' // N19: the user's own borrowing
  return null
}

/** The payment a link means: a hidden second message stands for the payment that was kept. */
const resolver = (byId) => (id) => {
  let row = byId.get(id) || null
  const seen = new Set()
  while (row && row.dup_state === 'MERGED' && row.dup_of && byId.has(row.dup_of) && !seen.has(row.id)) {
    seen.add(row.id)
    row = byId.get(row.dup_of)
  }
  return row
}

/** What of a payment may be passing through: your part, less any investment profit stated on it. */
const linkable = (row) => round(ownAmount(row) - statedGain(row))

const inOrder = (a, b) => a.created_at - b.created_at || String(a.id).localeCompare(String(b.id))

/**
 * Give every leg its payment, oldest link first, never more than your part of the payment across
 * all records. A leg that cannot be honoured is inactive: it counts in no sum and holds nothing.
 */
export const allocateLegs = (legs, txs) => {
  const byId = new Map(txs.map(t => [t.id, t]))
  const resolve = resolver(byId)
  const used = new Map()
  const out = [...legs].sort(inOrder).map(leg => {
    if (leg.is_hand) return { ...leg, active: true, problem: null, txId: null, at: leg.timestamp }
    const row = resolve(leg.transaction_id)
    let problem = linkProblem(row, leg.role)
    if (!problem && (used.get(row.id) || 0) + legTotal(leg) > linkable(row) + EPS) problem = 'too_big'
    if (!problem) used.set(row.id, round((used.get(row.id) || 0) + legTotal(leg)))
    return { ...leg, active: !problem, problem, txId: row ? row.id : null, at: row ? row.timestamp : leg.timestamp }
  })
  return { legs: out, used }
}

/** How much of a payment can still be linked (0 when it cannot be linked in that direction). */
export const availableToLink = (txId, legs, txs, role = null, ignoreLegId = null) => {
  const row = txs.find(t => t.id === txId)
  if (!row || linkProblem(row, role || (row.type === 'DEBIT' ? ROLE.LENT : ROLE.RETURNED))) return 0
  const { used } = allocateLegs(legs.filter(l => l.id !== ignoreLegId), txs)
  return Math.max(0, round(linkable(row) - (used.get(row.id) || 0)))
}

/**
 * The state of one record from its allocated legs.
 * personOwes = lent - returned - written off. youOwe = borrowed - repaid. Closed when both are
 * exactly zero (and the user has not reopened it). Returning or repaying more principal than there
 * is keeps it open (`over`): the excess belongs in `extra`.
 * net = extra received - extra paid; it counts (netCounted) only while closed.
 */
export const summarise = (record, allocated) => {
  const legs = allocated.filter(l => l.record_id === record.id)
  const active = legs.filter(l => l.active)
  const sum = (role, key) => round(active.filter(l => l.role === role).reduce((s, l) => s + (l[key] || 0), 0))
  const borrowed = sum(ROLE.BORROWED, 'principal')
  const lent = sum(ROLE.LENT, 'principal')
  const returned = sum(ROLE.RETURNED, 'principal')
  const repaid = sum(ROLE.REPAID, 'principal')
  const extraReceived = round(sum(ROLE.BORROWED, 'extra') + sum(ROLE.RETURNED, 'extra'))
  const extraPaid = round(sum(ROLE.LENT, 'extra') + sum(ROLE.REPAID, 'extra'))
  const writtenOff = record.written_off > 0 ? Math.max(0, Math.min(record.written_off, round(lent - returned))) : 0
  const personDiff = round(lent - returned - writtenOff)
  const youDiff = round(borrowed - repaid)
  const balanced = active.length > 0 && Math.abs(personDiff) < EPS && Math.abs(youDiff) < EPS
  const closed = balanced && !record.reopened
  const personOwes = Math.max(0, personDiff)
  const youOwe = Math.max(0, youDiff)
  const net = round(extraReceived - extraPaid)
  return {
    record,
    id: record.id,
    legs,
    borrowed, lent, returned, repaid,
    extraReceived, extraPaid, net,
    netCounted: closed ? net : 0,
    writtenOff,
    writtenOffAt: writtenOff ? record.written_off_at : null,
    personOwes,
    youOwe,
    over: { returned: Math.max(0, -personDiff), repaid: Math.max(0, -youDiff) },
    held: Math.max(0, round(youOwe - personOwes)),
    balanced,
    closed,
    lastAt: active.length ? Math.max(...active.map(l => l.at)) : null,
    askReturned: !closed && repaid > 0 && personOwes > 0 && !active.some(l => l.role === ROLE.RETURNED),
    returnSettled: closed || (lent > 0 && personDiff < EPS),
    repaySettled: closed || (borrowed > 0 && youDiff < EPS),
    problems: legs.filter(l => !l.active).map(l => ({ legId: l.id, problem: l.problem })),
  }
}

export const passSummaries = (records, legs, txs) => {
  const allocated = allocateLegs(legs, txs).legs
  return records.map(r => summarise(r, allocated))
}

/** The rows that carry what does count: [{ key, type, amount, timestamp, title, interest }]. */
const countedRows = (s) => {
  const out = []
  const title = s.record.title
  if (s.closed && Math.abs(s.net) >= EPS) {
    out.push({ key: netRowKey(s.id), type: s.net > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(s.net), timestamp: s.lastAt, title, interest: true })
  }
  if (s.writtenOff > 0) {
    out.push({ key: writeOffRowKey(s.id), type: 'DEBIT', amount: s.writtenOff, timestamp: s.writtenOffAt, title, interest: false })
  }
  return out
}

/**
 * What the transactions table must look like:
 * { summaries, passAmounts: Map(txId -> number|null) for every row that needs checking,
 *   rows: counted rows that must exist, handRows: Map(mirrorId -> leg) }.
 * A deleted payment that is still linked keeps its stored value, so restoring it is exact.
 */
export const planPass = ({ records, legs, txs }) => {
  const known = new Set(records.map(r => r.id))
  const { legs: allocated, used } = allocateLegs(legs.filter(l => known.has(l.record_id)), txs)
  const summaries = records.map(r => summarise(r, allocated))
  const linked = new Set(allocated.map(l => l.transaction_id).filter(Boolean))
  const passAmounts = new Map()
  for (const t of txs) {
    if (isPassRow(t) || (t.is_deleted && linked.has(t.id))) continue
    passAmounts.set(t.id, used.get(t.id) || null)
  }
  const handRows = new Map(allocated.filter(l => l.is_hand && l.mirror_id).map(l => [l.mirror_id, l]))
  return { summaries, passAmounts, rows: summaries.flatMap(countedRows), handRows }
}

/** Fields of the row that moves an account balance for a hand-entered leg. It counts nowhere. */
export const handRowFields = (record, leg) => {
  const type = isInRole(leg.role) ? 'CREDIT' : 'DEBIT'
  return {
    source: PASS_SOURCE.HAND,
    type,
    amount: legTotal(leg),
    pass_amount: legTotal(leg),
    timestamp: leg.timestamp,
    merchant: record.title,
    // A stored kind keeps transfer pairing and payee rules away from it.
    kind: type === 'DEBIT' ? KIND.SPEND : KIND.INCOME,
  }
}

/** Totals for the Money section: only open records add to them. */
export const passTotals = (summaries) => {
  const open = summaries.filter(s => !s.closed)
  const add = (key) => round(open.reduce((sum, s) => sum + s[key], 0))
  return { openCount: open.length, personOwes: add('personOwes'), youOwe: add('youOwe'), held: add('held') }
}

/**
 * How much to take off "money you have right now" for money held for lenders.
 * cardDues: [{ id, outstanding }]. When the lender is a tracked card, its dues are already taken
 * off, so the part of the held money those dues cover is not taken off again (unless the user said
 * the debt is not in the dues: in_card_dues false). A card's dues cover each amount once.
 * Returns { held, deducted, coveredByDues }.
 */
export const heldDeduction = (summaries, cardDues = []) => {
  const cover = new Map(cardDues.map(d => [d.id, Math.max(0, d.outstanding)]))
  let held = 0
  let covered = 0
  for (const s of [...summaries].sort((a, b) => inOrder(a.record, b.record))) {
    if (!(s.held > 0)) continue
    held += s.held
    const card = s.record.lender_card_id
    if (!card || s.record.in_card_dues === false || !cover.has(card)) continue
    const used = Math.min(s.held, cover.get(card))
    cover.set(card, cover.get(card) - used)
    covered += used
  }
  return { held: round(held), deducted: round(held - covered), coveredByDues: round(covered) }
}

/** What is still outstanding for a role, used to rank suggestions and prefill a leg. */
export const outstandingFor = (summary, role) => {
  if (role === ROLE.RETURNED) return summary.personOwes
  if (role === ROLE.REPAID) return summary.youOwe
  return 0
}

/** A first guess for the two boxes of a leg. Interest is never assumed for a first-time leg. */
export const suggestedSplit = (summary, role, available) => {
  const due = outstandingFor(summary, role)
  if (role === ROLE.BORROWED || role === ROLE.LENT) return { principal: available, extra: 0 }
  const principal = Math.min(available, due)
  return { principal, extra: round(available - principal) }
}

/**
 * Payments that could be a leg, best first: [{ t, available, reasons: ['amount'|'name'] }].
 * Suggestions only; the user must confirm each one.
 */
export const suggestLegs = (summary, role, legs, txs, { now = Date.now(), limit = 5 } = {}) => {
  const { used } = allocateLegs(legs, txs)
  const due = outstandingFor(summary, role)
  const who = norm(role === ROLE.LENT || role === ROLE.RETURNED ? summary.record.person : summary.record.lender)
  const since = (summary.lastAt || now) - SUGGEST_DAYS * DAY
  const out = []
  for (const t of txs) {
    if (linkProblem(t, role) || t.timestamp < since) continue
    const available = round(linkable(t) - (used.get(t.id) || 0))
    if (!(available > 0)) continue
    const reasons = []
    if (due > 0 && available >= due - EPS && available <= due * 1.25) reasons.push('amount')
    if (who.length >= 3 && norm(`${t.merchant} ${t.raw_text || ''}`).includes(who)) reasons.push('name')
    if (reasons.length) out.push({ t, available, reasons })
  }
  return out
    .sort((a, b) => b.reasons.length - a.reasons.length || Math.abs(a.available - due) - Math.abs(b.available - due) || b.t.timestamp - a.t.timestamp)
    .slice(0, limit)
}

const dismissed = (leg) => (leg.not_same || '').split(',').filter(Boolean)

/**
 * Real payments that look like a hand-entered leg: same direction and amount, nothing of it linked,
 * within HAND_MATCH_DAYS days. Until the user answers, both count. [{ legId, recordId, t }].
 */
export const handMatches = (legs, txs) => {
  const { used } = allocateLegs(legs, txs)
  const out = []
  for (const leg of legs.filter(l => l.is_hand).sort(inOrder)) {
    const no = dismissed(leg)
    const found = txs
      .filter(t => !linkProblem(t, leg.role) && !used.get(t.id) && !statedGain(t) && !no.includes(t.id) &&
        Math.abs(ownAmount(t) - legTotal(leg)) < EPS &&
        Math.abs(dayNumber(t.timestamp) - dayNumber(leg.timestamp)) <= HAND_MATCH_DAYS)
      .sort((a, b) => Math.abs(a.timestamp - leg.timestamp) - Math.abs(b.timestamp - leg.timestamp))
    for (const t of found) out.push({ legId: leg.id, recordId: leg.record_id, t })
  }
  return out
}

const sides = (s) => [
  { side: 'return', date: s.record.return_date, settled: s.returnSettled },
  { side: 'repay', date: s.record.repay_date, settled: s.repaySettled },
].filter(x => x.date && !x.settled)

/** For the Today line: unsettled dates due within DUE_SOON_DAYS days (overdue ones too), soonest first. */
export const dueSoon = (summaries, now = Date.now()) =>
  summaries
    .flatMap(s => sides(s).map(x => ({
      recordId: s.id,
      title: s.record.title,
      side: x.side,
      date: x.date,
      days: dayNumber(x.date) - dayNumber(now),
      amount: x.side === 'return' ? s.personOwes : s.youOwe,
    })))
    .filter(x => x.days <= DUE_SOON_DAYS)
    .sort((a, b) => a.date - b.date)

/** Local reminders that should be scheduled now: [{ id, title, body, at }], 9:00 on each unsettled date. */
export const passReminders = (summaries, now = Date.now()) =>
  summaries.flatMap(s => sides(s).map(x => {
    const at = new Date(x.date)
    at.setHours(REMINDER_HOUR, 0, 0, 0)
    return {
      id: `${REMINDER_PREFIX}${x.side}_${s.id}`,
      title: x.side === 'return' ? 'Money due back today' : 'Repayment due today',
      body: `${s.record.title}: ${x.side === 'return' ? 'the money was due back' : 'you planned to repay'} today.`,
      at: at.getTime(),
    }
  })).filter(r => r.at > now)
