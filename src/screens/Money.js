import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { Q } from '@nozbe/watermelondb'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { col, toPlain, watch } from '../data/util'
import { observeAccounts, observeCards } from '../data/accounts'
import { saveAccountForm, saveCardForm } from '../data/accountLinks'
import AccountSetup from '../components/accounts/AccountSetup'
import { UNASSIGNED } from '../services/LedgerFilter'
import { observeBalanceMovements, listAtmHistoryCandidates, listAppliedAtmHistory, getCashSummary } from '../data/cash'
import { listBalanceChecks } from '../data/balances'
import { observeBudgets, saveBudget } from '../data/budgets'
import { observeGoals, createGoal, updateGoal } from '../data/goals'
import { observeSubscriptions, fetchSubscriptions } from '../data/subscriptions'
import { observeSplits } from '../data/splits'
import { fetchLiveTransactions } from '../data/transactions'
import { formatMoney } from '../regions'
import { getSettings, peekSettings } from '../services/Settings'
import { buzz } from '../services/Haptics'
import { moneySummary, budgetView, planInsights, suggestionsFrom, owedView, signedMoney, accountActivity } from '../services/MoneyView'
import { HeroHeader, SegmentedControl } from '../components/kit'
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
import { SubscriptionSheet } from '../components/money/SubscriptionSheets'
import EveryMonthSection from '../components/money/EveryMonthSection'
import { everyMonthView, trackedGroups, withGroups } from '../services/RecurringView'
import { isDismissed } from '../services/SubscriptionDetector'
import { AtmHistorySheet, UnmatchedSheet } from '../components/money/CashSheets'
import AddMenu from '../components/money/AddMenu'
import useMoneyActions from '../components/money/useMoneyActions'
import PassSection from '../components/pass/PassSection'
import RecordForm from '../components/pass/RecordForm'
import RecordPage from '../components/pass/RecordPage'
import usePassWrite from '../components/pass/usePassWrite'
import { observePassRecords, observePassLegs, fetchPassSummaries, createRecord } from '../data/pass'
import { heldNote } from '../services/PassView'
import { uniqueToken } from '../utils/format'
import { observeLoans, observeLoanPayments, fetchLoans, fetchLoanPayments } from '../data/loans'
import { loansSummary } from '../services/Loans'
import { chargedAgain, stillUsing } from '../services/PlanState'
import AssetsSection from '../components/money/AssetsSection'
import AssetSheet from '../components/voyage/AssetSheet'
import { observeAssets } from '../data/assets'
import { loadVoyageState } from '../data/voyage'
import LoansSection from '../components/money/LoansSection'
import { LoanForm, LoanSheet } from '../components/money/LoanSheets'

const NOTHING_LOADED = { worth: null, at: 0, pocketId: null, checks: [], suggestions: [], dismissed: [], planGroups: {}, groups: {}, passing: [], loans: [], loanLinks: [], loanTxs: [], charged: {}, using: null, atm: { candidates: [], applied: [] } }

const loadUnobserved = async () => {
  const [settings, checks, txs, subs, candidates, applied, passing, voyage] = await Promise.all([
    getSettings(), listBalanceChecks(), fetchLiveTransactions(), fetchSubscriptions(),
    listAtmHistoryCandidates(), listAppliedAtmHistory(), fetchPassSummaries(), loadVoyageState(),
  ])
  const plainTxs = txs // fetchLiveTransactions already gives plain objects
  const plainSubs = subs.map(toPlain)
  const [loans, loanLinks] = await Promise.all([fetchLoans(), fetchLoanPayments()])
  // Loans also need hidden rows: a merged double stands for the payment that was kept.
  const loanTxs = loans.length ? (await col('transactions').query().fetch()).map(toPlain) : plainTxs
  const groups = trackedGroups(plainSubs, settings.planGroups, plainTxs)
  const chosenGroups = Object.fromEntries(plainSubs.map(s => [s.id, settings.planGroups[s.id] || groups[s.id]]))
  const found = withGroups(suggestionsFrom(plainTxs, { existing: plainSubs }), settings.planGroups)
  const dismissedKeys = settings.dismissedSubscriptions
  return {
    worth: voyage.state, // net worth from the same figures as the voyage on Today
    passing,
    at: Date.now(),
    pocketId: settings.cashPocketId,
    checks,
    suggestions: found.filter(s => !isDismissed(s, dismissedKeys)),
    dismissed: found.filter(s => isDismissed(s, dismissedKeys)),
    planGroups: settings.planGroups,
    groups,
    loans,
    loanLinks,
    loanTxs,
    charged: chargedAgain(plainSubs, plainTxs),
    using: stillUsing(plainSubs, plainTxs, chosenGroups)?.id || null,
    atm: { candidates: candidates.map(c => ({ ...c, tx: toPlain(c.tx) })), applied: applied.map(toPlain) },
  }
}

const Money = ({ accounts, cards, subscriptions, budgets, goals, splits, movements, recent, foreign, passRecords, passLegs, loanRows, loanPaymentRows, assetRows, navigation }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  // One sheet or form at a time: null | { kind, id? }
  const [sheet, setSheet] = useState(null)
  const [tick, setTick] = useState(0)
  const [page, setPage] = useState('worth') // 'worth' (what you have and owe) | 'plans' (budgets, goals, bills)
  const [loaded, setLoaded] = useState(NOTHING_LOADED)
  const close = useCallback(() => setSheet(null), [])
  const reload = useCallback(() => setTick(t => t + 1), [])
  const actions = useMoneyActions({ close, reload })

  useEffect(() => navigation.addListener('focus', reload), [navigation, reload])

  useEffect(() => {
    let alive = true
    loadUnobserved().then(next => { if (alive) setLoaded(next) }).catch(e => console.error('Money load failed', e))
    return () => { alive = false }
  }, [accounts, cards, subscriptions, movements, recent, passRecords, passLegs, loanRows, loanPaymentRows, assetRows, tick])
  const loans = useMemo(() => loansSummary({
    loans: loaded.loans, payments: loaded.loanLinks, txs: loaded.loanTxs, cards: cards.map(toPlain),
  }), [cards, loaded])
  const writePass = usePassWrite(reload)

  const summary = useMemo(() => moneySummary({
    accounts: accounts.map(toPlain), cards: cards.map(toPlain), txs: movements.map(toPlain),
    checks: loaded.checks, pocketId: loaded.pocketId, passing: loaded.passing, now: new Date().getTime(),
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

  // N21: what moved through each account and card in the current pay cycle or month.
  const activity = useMemo(() => accountActivity({
    txs: recent.map(toPlain), salarySource: peekSettings().salarySource, now: Math.max(loaded.at, new Date().getTime()),
  }), [recent, loaded])
  const goalRows = useMemo(() => goals.map(toPlain), [goals])
  const owed = useMemo(() => owedView(splits.map(toPlain), foreign.map(toPlain)), [splits, foreign])
  const subRows = useMemo(() => subscriptions.map(toPlain), [subscriptions])
  const monthly = useMemo(() => everyMonthView({
    subs: subRows, suggestions: loaded.suggestions, planGroups: loaded.planGroups, groups: loaded.groups, charged: loaded.charged,
    now: Math.max(loaded.at, new Date().getTime()),
  }), [subRows, loaded])
  const groupFor = (id) => monthly.sections.find(s => s.rows.some(r => r.id === id))?.id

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
  const loanView = find(loans.views, 'loan')
  const loanEdit = find(loaded.loans, 'loanForm')
  const assetRowsPlain = useMemo(() => assetRows.map(toPlain), [assetRows])
  const assetEdit = find(assetRowsPlain, 'assetForm')
  const again = subscription ? monthly.cancelled.find(c => c.id === subscription.id && c.chargedAgain) : null
  // Hidden as soon as it is answered, before the next reload.
  const usingSub = subRows.find(s => s.id === loaded.using && s.is_active) || null
  const model = (list, id) => list.find(x => x.id === id)
  const banks = accounts.filter(a => a.type !== 'CASH')

  // Save a form: close it first so a second tap cannot save twice.
  const save = (work) => {
    close()
    actions.run(async () => { await work(); buzz(); reload() })
  }

  const pickAdd = async (choice) => {
    if (choice === 'withdrawal') return open('withdrawal')
    if (choice === 'setup') return open('setup')
    if (choice === 'asset') return open('assetForm')
    if (choice === 'loan') return open('loanForm')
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
    !owed.people.length && !loaded.suggestions.length && !plan.payday && !passRecords.length && !loanRows.length && !assetRows.length

  const held = heldNote(summary)
  const startRecord = async (fields, options) => {
    close()
    const result = await writePass(() => createRecord(fields), options)
    if (result.ok) open('passRecord', result.id)
  }

  return (
    <View style={styles.screen}>
      <HeroHeader
        title="Money"
        right={(
          <TouchableOpacity style={styles.add} onPress={() => open('add')} accessibilityRole="button"
            accessibilityLabel={page === 'plans' ? 'Add a budget, savings goal or subscription' : 'Add an account, something you own, a loan or a card'}>
            <Ionicons name="add" size={20} color={colors.onHero} />
            <Text style={styles.addLabel}>Add</Text>
          </TouchableOpacity>
        )}
      >
        {loaded.worth ? (
          <View accessible>
            <Text style={styles.heroText}>Your net worth</Text>
            <Text style={styles.total} numberOfLines={1} adjustsFontSizeToFit>{signedMoney(loaded.worth.netWorth)}</Text>
            <Text style={styles.heroNote}>
              {`Savings and cash ${signedMoney(loaded.worth.accountsNet)} + things you own ${formatMoney(loaded.worth.assetsTotal)} - loans ${formatMoney(loaded.worth.loansOwed)}`}
              {loaded.worth.loansEstimated || summary.cardRows.some(r => r.due.estimated && r.due.outstanding > 0) ? '. Some figures are estimates' : ''}
              {summary.hasForeign ? '. Other currencies are not counted' : ''}
            </Text>
            {summary.totalUnknown ? <Text style={styles.heroNote}>Some accounts have no balance yet, so they count as nothing.</Text> : null}
            {held ? <Text style={styles.heroNote}>{held}</Text> : null}
          </View>
        ) : <Text style={styles.heroText}>Adding up what you have and owe...</Text>}
      </HeroHeader>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <SegmentedControl value={page} onChange={setPage} accessibilityLabel="Money page" style={styles.pages}
          options={[{ value: 'worth', label: 'Net worth' }, { value: 'plans', label: 'Plans' }]} />
        {page === 'worth' && empty ? (
          <>
            <EmptyState title="Nothing here yet" hint="Add your savings account with its balance, cash, something you own or a loan, and your net worth shows here." />
            <Button title="Add your first item" onPress={() => open('add')} />
          </>
        ) : page === 'worth' ? (
          <>
            <AccountsSection part="savings" summary={summary} activity={activity} onUnlinked={() => viewTransactions(UNASSIGNED)}
              atm={loaded.atm} onAccount={(id) => open('account', id)} onCard={(id) => open('card', id)}
              onUnmatched={() => open('unmatched')} onAtmHistory={() => open('atm')} />
            <AssetsSection assets={assetRowsPlain} onOpen={(id) => open('assetForm', id)} onAdd={() => open('assetForm')} />
            <AccountsSection part="cards" summary={summary} activity={activity} onUnlinked={() => viewTransactions(UNASSIGNED)}
              atm={loaded.atm} onAccount={(id) => open('account', id)} onCard={(id) => open('card', id)}
              onUnmatched={() => open('unmatched')} onAtmHistory={() => open('atm')} />
            <LoansSection summary={loans} onOpen={(id) => open('loan', id)} onAdd={() => open('loanForm')} />
          </>
        ) : (
          <>
            <EveryMonthSection view={monthly} dismissed={loaded.dismissed} onItem={(id) => open('subscription', id)}
              onAdd={() => open('subscriptionForm')} onTrack={actions.trackSuggestion} onDismiss={actions.dismissSuggestion}
              onMove={actions.changeGroup} onRestore={actions.restoreDismissed} using={usingSub}
              onKeep={(s) => actions.keepUsing(model(subscriptions, s.id))}
              onCancel={(s) => actions.markCancelled(model(subscriptions, s.id))} />
            <BudgetsSection view={plan.budgets} onEdit={(id) => open('budgetForm', id)} />
            <GoalsSection goals={goalRows} surplus={plan.surplus} onEdit={(id) => open('goalForm', id)} onAddMoney={(id) => open('goalMoney', id)} />
            <ComingUpSection payday={plan.payday} bills={plan.bills} onSubscription={(id) => open('subscription', id)} />
            <OwedSection owed={owed} onSettle={actions.settle} />
            <PassSection summaries={loaded.passing} onOpen={(id) => open('passRecord', id)} onStart={() => open('passForm')} />
          </>
        )}
      </ScrollView>

      <Snackbar key={actions.undoState ? actions.undoState.id : 'none'} message={actions.undoState ? actions.undoState.message : null}
        actionLabel="Undo" onAction={actions.undoLast} onDismiss={actions.dismissUndo} duration={8000} />

      {kind === 'add' ? <AddMenu page={page} onPick={pickAdd} onClose={close} /> : null}
      {kind === 'passForm' ? <RecordForm saveLabel="Create record" onSave={startRecord} onClose={close} /> : null}
      {kind === 'passRecord' ? <RecordPage key={sheet.id} recordId={sheet.id} onClose={() => { close(); reload() }} /> : null}
      {accountRow ? (
        <AccountSheet key={accountRow.id} row={accountRow} activity={activity} onClose={close}
          onAdjust={(row, value, clear) => actions.adjust({ ...row, account: model(accounts, row.id) }, value, clear)}
          onUseBank={actions.acceptBankFigure} onView={viewTransactions} onEdit={(id) => open('accountForm', id)}
          onWithdrawal={() => open('withdrawal')} onUsePocket={actions.choosePocket} />
      ) : null}
      {cardRow ? (
        <CardSheet key={cardRow.id} row={cardRow} activity={activity} onClose={close}
          onSetDue={(card, value) => actions.setDue(model(cards, card.id), value)}
          onEstimate={(card) => actions.backToEstimate(model(cards, card.id))}
          onPayment={(card, value) => actions.cardPayment(model(cards, card.id), value)}
          onView={viewTransactions} onEdit={(id) => open('cardForm', id)} />
      ) : null}
      {subscription ? (
        <SubscriptionSheet sub={subscription} onClose={close} onEdit={(id) => open('subscriptionForm', id)}
          group={groupFor(subscription.id)} onGroup={actions.changeGroup}
          onToggle={(s) => actions.toggleSubscription(model(subscriptions, s.id))}
          onDelete={(s) => actions.removeSubscription(model(subscriptions, s.id))}
          again={again ? again.subtitle.replace('Charged again: ', '') : null}
          onCancel={(s) => actions.markCancelled(model(subscriptions, s.id))} />
      ) : null}
      {kind === 'loanForm' ? (
        <LoanForm key={sheet.id || 'new'} loan={loanEdit} subs={subRows} cards={cards.map(toPlain)} onClose={close}
          onSaved={(id, fields) => { open('loan', id); actions.loanChanged(fields.remind) }} />
      ) : null}
      {loanView ? (
        <LoanSheet key={loanView.id} view={loanView} txs={loaded.loanTxs.filter(t => !t.is_deleted)} links={loaded.loanLinks} subs={subRows}
          onEdit={() => open('loanForm', loanView.id)} onChanged={() => actions.loanChanged(false)} onClose={close} />
      ) : null}
      <AssetSheet visible={kind === 'assetForm'} asset={assetEdit} onClose={close} onSaved={() => { close(); reload() }} />
      {kind === 'atm' ? <AtmHistorySheet {...loaded.atm} onApply={actions.applyAtm} onUndo={actions.undoAtm} onClose={close} /> : null}
      {kind === 'unmatched' ? <UnmatchedSheet items={summary.unmatched} banks={banks} onAssign={actions.assignSource} onClose={close} /> : null}

      <CashCountForm visible={kind === 'cashCount'} onClose={close} onSave={saveFirstCount} />
      <WithdrawalForm visible={kind === 'withdrawal'} accounts={banks} onClose={close} onSave={actions.saveWithdrawal} />
      <AccountForm visible={kind === 'accountForm'} account={accountEdit} onClose={close}
        onDelete={() => actions.removeAccount(accountEdit)}
        onSave={(v) => save(() => saveAccountForm(accountEdit, v))} />
      <CardForm visible={kind === 'cardForm'} card={cardEdit} onClose={close}
        onDelete={() => actions.removeCard(cardEdit)}
        onSave={(v) => save(() => saveCardForm(cardEdit, v))} />
      {kind === 'setup' ? <AccountSetup onClose={() => { close(); reload() }} /> : null}
      <SubscriptionForm visible={kind === 'subscriptionForm'} subscription={subEdit} onClose={close}
        group={subEdit ? groupFor(subEdit.id) : undefined}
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
  pages: { marginTop: spacing.lg },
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
  passRecords: observePassRecords(),
  passLegs: observePassLegs(),
  loanRows: observeLoans(),
  loanPaymentRows: observeLoanPayments(),
  assetRows: observeAssets(),
  movements: observeBalanceMovements(),
  // ~4 months of history feeds budgets, payday detection and the typical monthly surplus
  recent: watch(col('transactions').query(Q.where('is_deleted', false), Q.where('timestamp', Q.gte(Date.now() - 125 * 86400000)))),
  // Needed so a split of an other-currency payment is never added to home money.
  foreign: watch(col('transactions').query(Q.where('currency', Q.notEq(null)))),
}))(Money)
