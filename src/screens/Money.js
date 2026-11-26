import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { Q } from '@nozbe/watermelondb'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { col, toPlain, watch } from '../data/util'
import { observeAccounts, observeCards, createAccount, updateAccount, createCard, updateCard } from '../data/accounts'
import { observeBalanceMovements, listAtmHistoryCandidates, listAppliedAtmHistory, getCashSummary } from '../data/cash'
import { listBalanceChecks } from '../data/balances'
import { observeBudgets, saveBudget } from '../data/budgets'
import { observeGoals, createGoal, updateGoal } from '../data/goals'
import { observeSubscriptions, fetchSubscriptions } from '../data/subscriptions'
import { observeSplits } from '../data/splits'
import { fetchLiveTransactions } from '../data/transactions'
import { getSettings, peekSettings } from '../services/Settings'
import { buzz } from '../services/Haptics'
import { moneySummary, budgetView, planInsights, suggestionsFrom, owedView, signedMoney } from '../services/MoneyView'
import { HeroHeader } from '../components/kit'
import { Button, EmptyState, Snackbar } from '../components/ui'
import { AccountForm, CardForm, SubscriptionForm, CashCountForm, WithdrawalForm } from '../components/AccountForms'
import { BudgetForm, GoalForm, AddMoneyForm } from '../components/PlanForms'
import AccountsSection from '../components/money/AccountsSection'
import BudgetsSection from '../components/money/BudgetsSection'
import GoalsSection from '../components/money/GoalsSection'
import ComingUpSection from '../components/money/ComingUpSection'
import OwedSection from '../components/money/OwedSection'
import AccountSheet from '../components/money/AccountSheet'
import CardSheet from '../components/money/CardSheet'
import { SubscriptionSheet, SubscriptionListSheet } from '../components/money/SubscriptionSheets'
import { AtmHistorySheet, UnmatchedSheet } from '../components/money/CashSheets'
import AddMenu from '../components/money/AddMenu'
import useMoneyActions from '../components/money/useMoneyActions'
import { uniqueToken } from '../utils/format'

const NOTHING_LOADED = { at: 0, pocketId: null, checks: [], suggestions: [], atm: { candidates: [], applied: [] } }

const loadUnobserved = async () => {
  const [settings, checks, txs, subs, candidates, applied] = await Promise.all([
    getSettings(), listBalanceChecks(), fetchLiveTransactions(), fetchSubscriptions(),
    listAtmHistoryCandidates(), listAppliedAtmHistory(),
  ])
  return {
    at: Date.now(),
    pocketId: settings.cashPocketId,
    checks,
    suggestions: suggestionsFrom(txs, { existing: subs.map(toPlain), dismissed: settings.dismissedSubscriptions }),
    atm: { candidates: candidates.map(c => ({ ...c, tx: toPlain(c.tx) })), applied: applied.map(toPlain) },
  }
}

const Money = ({ accounts, cards, subscriptions, budgets, goals, splits, movements, recent, foreign, navigation }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  // One sheet or form at a time: null | { kind, id? }
  const [sheet, setSheet] = useState(null)
  const [tick, setTick] = useState(0)
  const [loaded, setLoaded] = useState(NOTHING_LOADED)
  const close = useCallback(() => setSheet(null), [])
  const reload = useCallback(() => setTick(t => t + 1), [])
  const actions = useMoneyActions({ close, reload })

  useEffect(() => navigation.addListener('focus', reload), [navigation, reload])

  useEffect(() => {
    let alive = true
    loadUnobserved().then(next => { if (alive) setLoaded(next) }).catch(e => console.error('Money load failed', e))
    return () => { alive = false }
  }, [accounts, cards, subscriptions, movements, recent, tick])

  const summary = useMemo(() => moneySummary({
    accounts: accounts.map(toPlain), cards: cards.map(toPlain), txs: movements.map(toPlain),
    checks: loaded.checks, pocketId: loaded.pocketId, now: new Date().getTime(),
  }), [accounts, cards, movements, loaded])

  // `loaded` is re-read on every focus, which also refreshes "today" and the salary source.
  const plan = useMemo(() => {
    const txs = recent.map(toPlain)
    const now = Math.max(loaded.at, new Date().getTime())
    return {
      budgets: budgetView({ budgets: budgets.map(toPlain), txs, salarySource: peekSettings().salarySource, now }),
      ...planInsights({ txs, subs: subscriptions.map(toPlain), now }),
    }
  }, [recent, budgets, subscriptions, loaded])

  const goalRows = useMemo(() => goals.map(toPlain), [goals])
  const owed = useMemo(() => owedView(splits.map(toPlain), foreign.map(toPlain)), [splits, foreign])
  const subRows = useMemo(() => subscriptions.map(toPlain), [subscriptions])

  const open = (kind, id) => setSheet({ kind, id })
  // Open the Ledger already filtered to this account or card. The token makes repeat taps count as new.
  const viewTransactions = (id) => {
    close()
    navigation.navigate('Ledger', { accountId: id, token: uniqueToken() })
  }

  const kind = sheet ? sheet.kind : null
  const find = (list, name) => (kind === name && sheet.id ? list.find(x => x.id === sheet.id) || null : null)
  const accountRow = find(summary.accountRows, 'account')
  const cardRow = find(summary.cardRows, 'card')
  const subscription = find(subRows, 'subscription')
  const accountEdit = find(accounts, 'accountForm')
  const cardEdit = find(cards, 'cardForm')
  const subEdit = find(subscriptions, 'subscriptionForm')
  const budgetEdit = find(budgets, 'budgetForm')
  const goalEdit = find(goals, 'goalForm')
  const moneyGoal = find(goals, 'goalMoney')
  const model = (list, id) => list.find(x => x.id === id)
  const banks = accounts.filter(a => a.type !== 'CASH')

  // Save a form: close it first so a second tap cannot save twice.
  const save = (work) => {
    close()
    actions.run(async () => { await work(); buzz(); reload() })
  }

  const pickAdd = async (choice) => {
    if (choice === 'withdrawal') return open('withdrawal')
    if (choice !== 'cash') return open(`${choice}Form`)
    const pocket = summary.accountRows.find(r => r.isPocket)
    if (pocket) return open('account', pocket.id)
    open('cashCount')
  }

  const saveFirstCount = (value) => actions.run(async () => {
    const current = await getCashSummary()
    actions.confirmCount(value, current ? current.balance : 0)
  })

  const hasMoney = summary.accountRows.length > 0 || summary.cardRows.length > 0
  const empty = !hasMoney && !budgets.length && !goals.length && !subscriptions.length &&
    !owed.people.length && !loaded.suggestions.length && !plan.payday

  return (
    <View style={styles.screen}>
      <HeroHeader
        title="Money"
        right={(
          <TouchableOpacity style={styles.add} onPress={() => open('add')} accessibilityRole="button"
            accessibilityLabel="Add account, card, cash, budget, goal or subscription">
            <Ionicons name="add" size={20} color={colors.onHero} />
            <Text style={styles.addLabel}>Add</Text>
          </TouchableOpacity>
        )}
      >
        {hasMoney ? (
          <View accessible>
            <Text style={styles.heroText}>Money you have right now</Text>
            <Text style={styles.total} numberOfLines={1} adjustsFontSizeToFit>{signedMoney(summary.total)}</Text>
            <Text style={styles.heroNote}>
              Bank plus cash, minus card dues
              {summary.cardRows.some(r => r.due.estimated && r.due.outstanding > 0) ? ' (some dues are estimates)' : ''}
              {summary.hasForeign ? '. Other currencies are not counted' : ''}
            </Text>
          </View>
        ) : <Text style={styles.heroText}>Add an account to see the money you have right now.</Text>}
      </HeroHeader>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {empty ? (
          <>
            <EmptyState title="Nothing here yet" hint="Add your bank account with its current balance. Add the last 4 digits so SMS alerts are matched to it." />
            <Button title="Add your first item" onPress={() => open('add')} />
          </>
        ) : null}
        <AccountsSection summary={summary} atm={loaded.atm} onAccount={(id) => open('account', id)} onCard={(id) => open('card', id)}
          onUnmatched={() => open('unmatched')} onAtmHistory={() => open('atm')} />
        <BudgetsSection view={plan.budgets} onEdit={(id) => open('budgetForm', id)} />
        <GoalsSection goals={goalRows} surplus={plan.surplus} onEdit={(id) => open('goalForm', id)} onAddMoney={(id) => open('goalMoney', id)} />
        <ComingUpSection payday={plan.payday} bills={plan.bills} subs={subRows} suggestions={loaded.suggestions}
          onSubscription={(id) => open('subscription', id)} onAllSubscriptions={() => open('subscriptions')}
          onTrack={actions.trackSuggestion} onDismiss={actions.dismissSuggestion} />
        <OwedSection owed={owed} onSettle={actions.settle} />
      </ScrollView>

      <Snackbar key={actions.undoState ? actions.undoState.id : 'none'} message={actions.undoState ? actions.undoState.message : null}
        actionLabel="Undo" onAction={actions.undoLast} onDismiss={actions.dismissUndo} duration={8000} />

      {kind === 'add' ? <AddMenu onPick={pickAdd} onClose={close} /> : null}
      {accountRow ? (
        <AccountSheet key={accountRow.id} row={accountRow} onClose={close}
          onAdjust={(row, value, clear) => actions.adjust({ ...row, account: model(accounts, row.id) }, value, clear)}
          onUseBank={actions.acceptBankFigure} onView={viewTransactions} onEdit={(id) => open('accountForm', id)}
          onWithdrawal={() => open('withdrawal')} onUsePocket={actions.choosePocket} />
      ) : null}
      {cardRow ? (
        <CardSheet key={cardRow.id} row={cardRow} onClose={close}
          onSetDue={(card, value) => actions.setDue(model(cards, card.id), value)}
          onEstimate={(card) => actions.backToEstimate(model(cards, card.id))}
          onPayment={(card, value) => actions.cardPayment(model(cards, card.id), value)}
          onView={viewTransactions} onEdit={(id) => open('cardForm', id)} />
      ) : null}
      {kind === 'subscriptions' ? <SubscriptionListSheet subs={subRows} onOpen={(id) => open('subscription', id)} onClose={close} /> : null}
      {subscription ? (
        <SubscriptionSheet sub={subscription} onClose={close} onEdit={(id) => open('subscriptionForm', id)}
          onToggle={(s) => actions.toggleSubscription(model(subscriptions, s.id))}
          onDelete={(s) => actions.removeSubscription(model(subscriptions, s.id))} />
      ) : null}
      {kind === 'atm' ? <AtmHistorySheet {...loaded.atm} onApply={actions.applyAtm} onUndo={actions.undoAtm} onClose={close} /> : null}
      {kind === 'unmatched' ? <UnmatchedSheet items={summary.unmatched} banks={banks} onAssign={actions.assignSource} onClose={close} /> : null}

      <CashCountForm visible={kind === 'cashCount'} onClose={close} onSave={saveFirstCount} />
      <WithdrawalForm visible={kind === 'withdrawal'} accounts={banks} onClose={close} onSave={actions.saveWithdrawal} />
      <AccountForm visible={kind === 'accountForm'} account={accountEdit} onClose={close}
        onDelete={() => actions.removeAccount(accountEdit)}
        onSave={(v) => save(() => (accountEdit
          ? updateAccount(accountEdit, { name: v.name.trim(), type: v.type, last4: v.last4 })
          : createAccount(v)))} />
      <CardForm visible={kind === 'cardForm'} card={cardEdit} onClose={close}
        onDelete={() => actions.removeCard(cardEdit)}
        onSave={(v) => save(() => (cardEdit ? updateCard(cardEdit, { ...v, name: v.name.trim() }) : createCard(v)))} />
      <SubscriptionForm visible={kind === 'subscriptionForm'} subscription={subEdit} onClose={close}
        onSave={(v) => { close(); actions.saveSubscription(subEdit, v) }} />
      <BudgetForm visible={kind === 'budgetForm'} budget={budgetEdit} onClose={close} takenCategories={budgets.map(b => b.category)}
        onSave={({ category, amount }) => save(async () => { await saveBudget(category, amount); await actions.refresh() })}
        onDelete={() => actions.removeBudget(budgetEdit)} />
      <GoalForm visible={kind === 'goalForm'} goal={goalEdit} onClose={close}
        onSave={(v) => save(() => (goalEdit ? updateGoal(goalEdit, v) : createGoal(v)))}
        onDelete={() => actions.removeGoal(goalEdit)} />
      <AddMoneyForm visible={!!moneyGoal} goal={moneyGoal} onClose={close}
        onSave={(amount) => { close(); actions.goalMoney(moneyGoal, amount) }} />
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: spacing.xl, paddingBottom: 96 },
  add: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 48, paddingHorizontal: spacing.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.onHero },
  addLabel: { ...type.bodyBold, color: colors.onHero },
  heroText: { ...type.body, color: colors.onHero },
  total: { ...type.display, color: colors.onHero, fontVariant: ['tabular-nums'] },
  heroNote: { ...type.caption, color: colors.onHero },
}))

export default withObservables([], () => ({
  accounts: observeAccounts(),
  cards: observeCards(),
  subscriptions: observeSubscriptions(),
  budgets: observeBudgets(),
  goals: observeGoals(),
  splits: observeSplits(),
  movements: observeBalanceMovements(),
  // ~4 months of history feeds budgets, payday detection and the typical monthly surplus
  recent: watch(col('transactions').query(Q.where('is_deleted', false), Q.where('timestamp', Q.gte(Date.now() - 125 * 86400000)))),
  // Needed so a split of an other-currency payment is never added to home money.
  foreign: watch(col('transactions').query(Q.where('currency', Q.notEq(null)))),
}))(Money)
