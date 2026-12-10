// N23 Voyage reads and writes: gathers what the pure state function needs from the database and settings.
// Nothing here changes a transaction.
import { col, toPlain } from './util'
import { getNetWorth } from './balances'
import { fetchAssets } from './assets'
import { fetchLoans, fetchLoanPayments } from './loans'
import { fetchLiveTransactions } from './transactions'
import { saveBudget } from './budgets'
import { getSettings, updateSettings } from '../services/Settings'
import { loansSummary } from '../services/Loans'
import { totalAssets } from '../services/Assets'
import { detectSalary } from '../services/Planning'
import { safeToSpend } from '../services/SafeToSpend'
import { deriveVoyageState } from '../services/Voyage'
import { OVERALL } from '../services/Budgets'
import { budgetRows } from '../services/VoyageSetup'
import { afterChange } from '../services/PostChange'

const round = (v) => Math.round(v * 100) / 100 + 0

const plainAll = async (name) => (await col(name).query().fetch()).map(toPlain)

/**
 * Take-home pay for the voyage. What the user typed wins; with nothing typed, the salary the app has seen
 * (the set-up pre-fills that, so what is confirmed is what is used). 0 when neither is known.
 */
export const incomeOf = (settings, detected) => {
  if (settings.voyageIncome > 0) return settings.voyageIncome
  return detected && detected.amount > 0 ? detected.amount : 0
}

/** What the set-up screens show: existing budget, a salary found in messages, balances, loans and assets. */
export const loadSetupFacts = async (now = Date.now()) => {
  const [settings, net, assets, loans, payments, txs, cards, budgets] = await Promise.all([
    getSettings(), getNetWorth(), fetchAssets(), fetchLoans(), fetchLoanPayments(), fetchLiveTransactions(), plainAll('credit_cards'), plainAll('budgets'),
  ])
  const savings = round(net.balances.filter(b => b.type !== 'CASH' && !b.unknown).reduce((s, b) => s + b.balance, 0))
  const summary = loansSummary({ loans, payments, txs, cards })
  const overall = budgets.find(b => b.category === OVERALL && b.amount > 0)
  const detected = detectSalary(txs.filter(t => t.type === 'CREDIT' && t.timestamp >= now - 200 * 86400000), now)
  return {
    overallBudget: overall ? overall.amount : null,
    detectedSalary: detected ? { merchant: detected.merchant, amount: detected.amount } : null,
    income: settings.voyageIncome > 0 ? settings.voyageIncome : null,
    savings, // bank and wallet balances the app knows
    cash: round(net.assets - savings), // the cash pocket, after withdrawals the app could not place
    balancesUnset: net.balances.filter(b => b.unknown).length, // accounts with no balance yet: they count as nothing
    assets,
    assetsTotal: totalAssets(assets),
    loans: summary.views.filter(v => !v.closed).map(v => ({ id: v.id, lender: v.lender, emi: v.loan.emi_amount || 0, owedText: v.owedText, inCardDues: v.inCardDues })),
    gentle: settings.voyageGentle !== false,
  }
}

/** The household budget as the app's one overall budget, plus a budget for each line. */
export const saveHouseholdBudget = async (lines, total) => {
  for (const row of budgetRows(lines, total)) await saveBudget(row.category, row.amount)
}

export const saveVoyageIncome = (value) => updateSettings({ voyageIncome: value })
export const setVoyageGentle = (on) => updateSettings({ voyageGentle: !!on })
export const completeVoyageSetup = () => updateSettings({ voyageSetupDone: true })

/** The whole voyage, from the database. The sea comes from the same figures as the pot. */
export const loadVoyageState = async (now = Date.now()) => {
  const [settings, net, assets, loans, payments, txs, cards, budgets, goals, subs] = await Promise.all([
    getSettings(), getNetWorth(), fetchAssets(), fetchLoans(), fetchLoanPayments(), fetchLiveTransactions(),
    plainAll('credit_cards'), plainAll('budgets'), plainAll('goals'), plainAll('subscriptions'),
  ])
  const summary = loansSummary({ loans, payments, txs, cards })
  const loanRows = summary.views.map(v => ({
    id: v.id, lender: v.lender, emi_amount: v.loan.emi_amount, owed: v.owed.amount, owedIsEstimate: v.owed.state === 'estimated',
    end_date: v.loan.end_date, started_at: v.loan.started_at, borrowed: v.loan.borrowed, interest_rate: v.loan.interest_rate,
    closed_at: v.loan.closed_at, card_id: v.loan.card_id, in_card_dues: v.loan.in_card_dues,
  }))
  const pot = safeToSpend({ txs, budgets, goals, subscriptions: subs, salarySource: settings.salarySource, now })
  const detected = detectSalary(txs.filter(t => t.type === 'CREDIT' && t.timestamp >= now - 200 * 86400000), now)
  const sea = pot.available
    ? { budget: pot.spendable, spent: round(pot.spendable - pot.left), dayOfPeriod: Math.max(1, pot.totalDays - pot.daysLeft + 1), daysInPeriod: pot.totalDays }
    : { budget: null, spent: 0, dayOfPeriod: 1, daysInPeriod: 30 }
  const state = deriveVoyageState({
    income: incomeOf(settings, detected), ...sea,
    accountsNet: net.total, assetsTotal: totalAssets(assets), loans: loanRows,
    previousTier: settings.voyagePreviousTier, gentle: settings.voyageGentle !== false, now,
    periodKey: `${pot.period.mode}:${pot.period.start}`, periodStart: pot.period.start, previous: settings.voyageSummary,
  })
  return { state, pot }
}

/** Remember that this period's rescue sheet was dealt with, so it is not offered again until the next period. */
export const rememberRescuePeriod = (periodKey) => updateSettings({ voyageRescueSeen: periodKey || null })

/**
 * Carry on after the budget ran out. `raise` and `cover` save the new overall budget; `keep` saves nothing and
 * remembers the period (periodKey, or the current one) so the sheet is not offered again that period. A raise
 * does not remember it: if the new budget is used up too, the sheet is offered again. Never a dead end.
 */
export const applyRescue = async (option, periodKey = null) => {
  if (!option || !option.id) return
  if (option.id !== 'keep') {
    if (!(option.newBudget > 0)) return
    await saveBudget(OVERALL, option.newBudget)
  }
  if (option.id === 'keep') {
    await rememberRescuePeriod(periodKey || (await loadVoyageState()).state.summary.periodKey)
    return
  }
  await afterChange().catch(e => console.error('Update after rescue failed', e))
}

/** Remember this voyage, so the next one can tell what changed (a new boat, a closed loan, a new period). */
export const commitVoyageState = (state) => updateSettings({ voyagePreviousTier: state.tier, voyageSummary: state.summary })
