// N18: what the Today pot should animate since it was last seen. Pure: plain objects in and out.
// It decides coins, labels and fill levels only. It never changes an amount: the level it ends on
// is always result.pot.fill.

import { spendEntries, incomeEntries, formatMoney } from './Analytics'
import { PASS_SOURCE, roundMoney } from './MoneyKind'
import { isSalaryCredit } from './PayCycle'

const DAY = 86400000

/** A payment dated this long before the last look still counts as a change (a late message). */
export const LATE_DAYS = 3
/** This many newly added older payments at once means history was imported: stay quiet. */
export const BULK_OLD_ROWS = 10
/** Rows saved this close to a look are remembered by id, in case they had not reached the screen. */
export const SLACK_MS = 60000

export const MIN_COINS = 3
export const MAX_COINS = 12
export const SALARY_COINS = 18

const usable = (seen) => !!seen && seen.v === 1 && Number.isFinite(seen.at) && Number.isFinite(seen.fill) && Array.isArray(seen.recent)

/** The level to hold until the changes since `seen` have been looked at; null = draw the live one. */
export const levelBefore = (seen, result) => (result && result.available && usable(seen) ? seen.fill : null)

const takeSnapshot = (txs, result, seen, now) => {
  const recent = new Set(txs.filter(t => t.created_at >= now - SLACK_MS).map(t => t.id))
  // Kept for a moment even when the row is gone, so deleting and undoing does not play it again.
  if (usable(seen) && now - seen.at < SLACK_MS) seen.recent.forEach(id => recent.add(id))
  return { v: 1, at: now, periodStart: result.period.start, fill: result.pot.fill, recent: [...recent] }
}

/** More coins for a larger share of the pot, within MIN_COINS..MAX_COINS. */
export const coinCount = (amount, spendable) => {
  const share = spendable > 0 ? Math.min(1, Math.max(0, amount / spendable)) : 1
  return MIN_COINS + Math.round(Math.sqrt(share) * (MAX_COINS - MIN_COINS))
}

const total = (entries) => roundMoney(entries.reduce((sum, e) => sum + Math.abs(e.amount), 0))

/**
 * The payments added since the last look that are recent enough to be news. Edits and deletions of
 * older rows are not here: they only move the level.
 */
const newRows = (txs, result, seen, now) => {
  const known = new Set(seen.recent)
  const added = txs.filter(t => !t.is_deleted && t.created_at >= seen.at - SLACK_MS && !known.has(t.id) && t.source !== PASS_SOURCE.HAND)
  const oldest = seen.at - LATE_DAYS * DAY
  if (added.filter(t => t.timestamp < oldest).length >= BULK_OLD_ROWS) return new Set()
  const from = Math.max(result.period.start, oldest)
  return new Set(added.filter(t => t.timestamp >= from && t.timestamp < result.period.end && t.timestamp <= now + DAY).map(t => t.id))
}

/**
 * input: { txs: all live plain transactions, result: safeToSpend(), seen: the last snapshot or null,
 *          salarySource, now }
 * Returns { snapshot, from, to, phases }. `snapshot` is to be saved at once (so nothing replays);
 * null when there is no pot. phases (money in first, then out; empty = no coins):
 * [{ kind: 'in' | 'out', amount, coins, label, salary, from, to }] with fill levels 0..1.
 */
export const planPot = ({ txs, result, seen = null, salarySource = null, now = Date.now() }) => {
  if (!result || !result.available) return { snapshot: null, from: 0, to: 0, phases: [] }
  const snapshot = takeSnapshot(txs, result, seen, now)
  const to = result.pot.fill
  if (!usable(seen)) return { snapshot, from: to, to, phases: [] }

  const fresh = newRows(txs, result, seen, now)
  if (!fresh.size) return { snapshot, from: seen.fill, to, phases: [] }

  const { start, end } = result.period
  const spends = spendEntries(txs, start, end).filter(e => fresh.has(e.t.id))
  const out = spends.filter(e => e.amount > 0)
  const refunds = spends.filter(e => e.amount < 0)
  const income = incomeEntries(txs, start, end).filter(e => fresh.has(e.t.id) && e.amount > 0)
  const salary = income.filter(e => isSalaryCredit(e.t, salarySource))
  const raises = refunds.length > 0 || (salary.length > 0 && result.inputs.basis === 'salary')

  // A new period without a salary landing starts full; a salary fills up from what was left.
  const newPeriod = result.period.start > seen.periodStart
  const from = newPeriod && !salary.length ? 1 : seen.fill

  const phases = []
  const came = [...income, ...refunds]
  if (came.length) {
    const amount = total(came)
    let level = from
    if (raises) {
      // Where the pot stood before the new spending. Bills were already set aside, so they move nothing.
      const bills = new Set((result.bills || []).map(b => b.paidTxId).filter(Boolean))
      const lowered = total(out.filter(e => !bills.has(e.t.id)))
      level = out.length && result.spendable > 0 ? Math.max(from, Math.min(1, to + lowered / result.spendable)) : to
    }
    let coins = raises ? coinCount(amount, result.spendable) : MIN_COINS
    if (salary.length) coins = SALARY_COINS
    let label = `+${formatMoney(amount)} ${income.length ? 'came in' : 'refund'}`
    if (salary.length) label = 'Salary arrived'
    phases.push({ kind: 'in', amount, coins, label, salary: salary.length > 0, from, to: level })
  }
  if (out.length) {
    const amount = total(out)
    phases.push({
      kind: 'out', amount, coins: coinCount(amount, result.spendable), label: `−${formatMoney(amount)} spent`, salary: false,
      from: phases.length ? phases[0].to : from, to,
    })
  }
  return { snapshot, from: phases.length ? from : seen.fill, to, phases }
}
