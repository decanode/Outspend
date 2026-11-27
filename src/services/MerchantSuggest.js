// What the bundled merchant list (MerchantMatcher) would change on one payment, after every
// protection. Pure and computed on demand: nothing is stored. New captures, the suggestion screens
// show and the old-payment review all go through suggestionFor.
import { matchMerchant } from './MerchantMatcher'
import { KIND, effectiveKind, ruleKindFor, isPassRow } from './MoneyKind'
import { findRule } from './RuleEngine'
import { extractVpa } from './RegexEngine'
import { isCardPaymentText } from './TransferDetector'
import { isCashWithdrawal } from './CashPocket'
import { getRegion } from '../regions'
import { categoryInfo, categoryId, categoryValue, subOf } from '../constants/categories'

/**
 * A stored category has no record of who chose it. It is certainly not the user's only when there
 * is none, or when a captured message's row has not been written to since it was created.
 */
const categoryIsOpen = (row) => !row.category || (row.source === 'SMS' && row.updated_at === row.created_at)

/** The user, a rule or the cash and transfer logic already settled this row. */
const isSettled = (row, rules) =>
  isPassRow(row) || row.type !== 'DEBIT' || row.is_deleted ||!!row.to_account_id || isCashWithdrawal(row) ||
  row.kind_source === 'USER' || row.transfer === 'AUTO' || row.transfer === 'USER' ||
  !!row.merchant_rule_id || !!findRule(rules, row)

/**
 * row: a stored (plain or model) payment, or a draft being captured. rules: the user's payee rules.
 * Returns null when there is nothing to change, else
 * { current: { kind, category, sub }, proposed: { kind, category, sub }, confidence, reason, displayName }.
 * `current.kind` is what the row counts as now. Never changes the payee name or needs_review.
 */
export const suggestionFor = (row, { rules = [], region = getRegion().id } = {}) => {
  if (isSettled(row, rules)) return null
  const found = matchMerchant({
    payee: row.merchant, vpa: extractVpa(row.raw_text), text: row.raw_text, region, type: row.type,
  })
  if (!found || found.kind === KIND.CASH) return null
  if (found.kind !== KIND.TRANSFER && isCardPaymentText(row.raw_text)) return null

  const current = {
    kind: effectiveKind(row),
    category: row.category || null,
    sub: subOf(row.category, row.category_sub),
  }
  const proposed = { ...current }
  // A stored kind is a choice already made (by the user, a rule, or accepted earlier).
  if (!row.kind && found.kind !== current.kind && ruleKindFor(found.kind, row)) proposed.kind = found.kind

  if (found.kind === KIND.SPEND && proposed.kind === KIND.SPEND && categoryIsOpen(row)) {
    const value = categoryValue(found.group)
    if (value && !categoryInfo(value).hidden) {
      if (categoryId(row.category) !== found.group) {
        proposed.category = value
        proposed.sub = subOf(value, found.sub)
      } else if (!current.sub) {
        proposed.sub = subOf(row.category, found.sub)
      }
    }
  }

  const same = ['kind', 'category', 'sub'].every(k => current[k] === proposed[k])
  if (same) return null
  return { current, proposed, confidence: found.confidence, reason: found.reason, displayName: found.displayName }
}

/**
 * The columns that turn `row` into the proposal. A kind is only written when it differs from what
 * the row already counts as, so ordinary spending keeps no stored kind and transfer pairing still
 * sees it.
 */
export const suggestionPatch = ({ current, proposed }, kindSource) => {
  const patch = {}
  if (proposed.category !== current.category || proposed.sub !== current.sub) {
    patch.category = proposed.category
    patch.category_sub = proposed.sub
  }
  if (proposed.kind !== current.kind) {
    patch.kind = proposed.kind
    patch.kind_source = kindSource
  }
  return patch
}
