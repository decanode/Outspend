import { col, watch } from './util'
import { database } from '../db'
import { applyRuleToExisting } from './transactions'
import { RULE_KINDS } from '../services/MoneyKind'
import { subOf } from '../constants/categories'

export const observeRules = () => watch(col('merchant_rules').query())
export const fetchRules = () => col('merchant_rules').query().fetch()

const usualKind = (kind) => (RULE_KINDS.includes(kind) ? kind : null)

/**
 * Create a rule and apply its name and category to matching transactions (not with
 * applyToPast: false). Its usual kind reaches earlier payments only with applyKindToPast, because
 * that changes past totals.
 */
export const createRule = async ({ pattern, mapped_merchant, category, category_sub, kind }, { applyToPast = true, applyKindToPast = false } = {}) => {
  const rule = await database.write(() =>
    col('merchant_rules').create(r => {
      r.pattern = pattern.trim()
      r.mapped_merchant = mapped_merchant.trim()
      r.category = category || null
      r.category_sub = subOf(category, category_sub)
      r.kind = usualKind(kind)
    })
  )
  const updated = applyToPast ? await applyRuleToExisting(rule, { applyKind: applyKindToPast }) : 0
  return { rule, updated }
}

export const updateRule = async (rule, patch, { applyToPast = true, applyKindToPast = false } = {}) => {
  const clean = { ...patch }
  if ('kind' in clean) clean.kind = usualKind(clean.kind)
  await database.write(() => rule.update(r => Object.assign(r, clean)))
  return applyToPast ? applyRuleToExisting(rule, { applyKind: applyKindToPast }) : 0
}

export const deleteRule = (rule) => database.write(() => rule.destroyPermanently())
