import React, { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, TouchableOpacity, AppState, Platform, StyleSheet } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { pasteAndOffer } from '../components/captureFlow'
import HowToCapture from './HowToCapture'
import withObservables from '@nozbe/with-observables'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { ListRow } from '../components/kit'
import { Button, Sheet } from '../components/ui'
import TransactionForm from '../components/TransactionForm'
import TransactionDetail from '../components/TransactionDetail'
import useDeleteWithUndo from '../components/useDeleteWithUndo'
import Sort from './Sort'
import { saveNewEntry } from '../data/entries'
import { formatMoney } from '../services/Analytics'
import { safeToSpend } from '../services/SafeToSpend'
import { startOfDay, addDays } from '../services/DayMath'
import { detectSalary } from '../services/Planning'
import { salaryKey } from '../services/PayCycle'
import { buildSortQueue, sortSummary } from '../services/SortQueue'
import {
  potLine, budgetInvite, flagNotes, workingSteps, paydayLine, todaySpends, periodNoun, longDay, clockTime,
} from '../services/TodayText'
import { peekSettings, updateSettings } from '../services/Settings'
import { observeAccounts, observeCards } from '../data/accounts'
import AccountSetup from '../components/accounts/AccountSetup'
import NotificationAccessSheet from '../components/notifications/NotificationAccessSheet'
import useNotificationAccess from '../components/notifications/useNotificationAccess'
import { notificationNudge } from '../services/NotificationAccess'
import { afterChange } from '../services/PostChange'
import { confirmSalarySource, dismissSalaryCandidate } from '../data/payCycle'
import { observeBudgets } from '../data/budgets'
import { observeGoals } from '../data/goals'
import { observeSubscriptions } from '../data/subscriptions'
import { observeLoans } from '../data/loans'
import { observeAssets } from '../data/assets'
import { recurringCard } from '../services/RecurringView'
import { suggestionsFrom } from '../services/MoneyView'
import { observePassRecords, observePassLegs, fetchPassSummaries } from '../data/pass'
import { dueSoon } from '../services/PassThrough'
import { dueLines } from '../services/PassView'
import RecordPage from '../components/pass/RecordPage'
import VoyageScene from '../components/voyage/VoyageScene'
import VoyageSheet from '../components/voyage/VoyageSheet'
import VoyageSetup from '../components/voyage/VoyageSetup'
import RescueSheet from '../components/voyage/RescueSheet'
import useVoyageStage from '../components/voyage/useVoyageStage'
import { observeLiveTransactions } from '../data/transactions'
import { toPlain } from '../data/util'
import { categoryInfo, categoryLabel } from '../constants/categories'
import { useApp } from '../AppContext'

const DAY = 86400000
const latest = (ts) => Math.max(ts, Date.now())

const categoryIcon = (name) => `${categoryInfo(name).icon}-outline`

/** "Now", refreshed when the app or this tab comes back and when the date changes. */
const useNow = (navigation) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') tick() })
    const unfocus = navigation.addListener('focus', tick)
    return () => { app.remove(); unfocus() }
  }, [navigation])
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1000, addDays(now, 1) - Date.now() + 1000))
    return () => clearTimeout(timer)
  }, [now])
  return now
}

/**
 * Today is the voyage: the animated scene fills the screen (the approved scene, see docs/redesign/VOYAGE_SCENE.md)
 * and everything else lives in a sheet that pulls up from the bottom. The number and its line are always visible;
 * the rest of what Today always had (prompts, payments to sort, today's spends, reports) is in the sheet.
 */
const Today = ({ navigation, txs, budgets, goals, subscriptions, passRecords, passLegs, accounts, cards, loans, assets }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const clock = useNow(navigation)
  const [sorting, setSorting] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const ios = Platform.OS === 'ios'
  const [selected, setSelected] = useState(null)
  // N21: until a bank account or card exists, Today asks for them first. "Later" puts it away for good.
  const [settingUp, setSettingUp] = useState(false)
  const [setupDismissed, setSetupDismissed] = useState(() => !!peekSettings().accountSetupDismissed)
  const askForAccounts = !setupDismissed && cards.length === 0 && !accounts.some(a => a.type !== 'CASH')
  const dismissSetup = () => { setSetupDismissed(true); updateSettings({ accountSetupDismissed: true }) }
  // Android: small payments no longer get a text, so Today offers payment notifications (once a week at most).
  const notif = useNotificationAccess()
  const [showNotif, setShowNotif] = useState(false)
  const [notifLater, setNotifLater] = useState(() => peekSettings().notificationNudgeDismissedAt)
  const notifNudge = notificationNudge({ ...notif, accepted: !!peekSettings().notificationAccessAccepted, dismissedAt: notifLater })
  const dismissNotif = () => { const at = Date.now(); setNotifLater(at); updateSettings({ notificationNudgeDismissedAt: at }) }
  const [requestDelete, undoBar] = useDeleteWithUndo()
  const { bumpPrefs, pendingSalary, clearPendingSalary } = useApp()
  // N23: the voyage set-up is offered once; "Later" puts it away (Settings > Money keeps it).
  const [voyageSetup, setVoyageSetup] = useState(false)
  const [voyageLater, setVoyageLater] = useState(() => !!peekSettings().voyageSetupDismissed)
  const dismissVoyage = () => { setVoyageLater(true); updateSettings({ voyageSetupDismissed: true }) }
  const [expanded, setExpanded] = useState(false)

  const { now, result, salarySource, payday, candidate, spends, waiting, recurring, hasAny } = useMemo(() => {
    // A payment saved since the last tick must not look like it is in the future.
    const at = latest(clock)
    const settings = peekSettings()
    const plain = txs.map(toPlain)
    const salary = detectSalary(plain.filter(t => t.type === 'CREDIT' && t.timestamp >= at - 200 * DAY), at)
    const subs = subscriptions.map(toPlain)
    const found = suggestionsFrom(plain, { existing: subs, dismissed: settings.dismissedSubscriptions, now: at })
    return {
      now: at,
      recurring: recurringCard({ subs, txs: plain, newCount: found.length, now: at }),
      result: safeToSpend({
        txs: plain, budgets: budgets.map(toPlain), goals: goals.map(toPlain), subscriptions: subs,
        salarySource: settings.salarySource, now: at,
      }),
      salarySource: settings.salarySource,
      payday: paydayLine(salary),
      candidate: !settings.salarySource && salary && !(settings.salaryDismissed || []).includes(salaryKey(salary.merchant)) ? salary : null,
      spends: todaySpends(plain, startOfDay(at), addDays(at, 1)),
      waiting: sortSummary(buildSortQueue(plain)),
      hasAny: plain.length > 0,
    }
  }, [txs, budgets, goals, subscriptions, clock])

  const byId = useMemo(() => new Map(txs.map(t => [t.id, t])), [txs])

  // Passing-through dates: a line appears only when one is due within 7 days (or overdue).
  const [passing, setPassing] = useState([])
  const [openRecord, setOpenRecord] = useState(null)
  useEffect(() => {
    let alive = true
    fetchPassSummaries()
      .then(next => { if (alive) setPassing(next) })
      .catch(e => console.error('Could not load passing-through dates', e))
    return () => { alive = false }
  }, [txs, passRecords, passLegs, clock, openRecord])
  const due = dueLines(dueSoon(passing, now))
  const notes = flagNotes(result)

  // The voyage: the state is worked out from the same data; ceremonies and the rescue offer come from it.
  const sceneRef = useRef(null)
  const stage = useVoyageStage({ sceneRef, deps: [txs, budgets, goals, subscriptions, accounts, cards, loans, assets, clock] })
  const voyage = stage.state
  const gentle = peekSettings().voyageGentle !== false
  const setupDone = !!peekSettings().voyageSetupDone

  // The scene stops while it cannot be seen: another tab, a sheet or page on top of it.
  const focused = useIsFocused()
  const covered = sorting || settingUp || showNotif || explaining || showHelp || !!selected || !!openRecord || !!pendingSalary || voyageSetup || stage.rescue.open

  let sortTitle = 'Payments to sort'
  if (!waiting.duplicates) sortTitle = waiting.count === 1 ? 'Payment waiting for a name' : 'Payments waiting for a name'
  else if (!waiting.unnamed) sortTitle = waiting.count === 1 ? 'Possible double payment to check' : 'Possible double payments to check'

  const holes = voyage ? voyage.holes : []
  const patched = holes.length ? Math.round((holes.reduce((s, h) => s + h.patchProgress, 0) / holes.length) * 100) : 0

  const peek = (
    <View style={styles.peek}>
      {result.available ? (
        <>
          <View style={styles.peekRow}>
            <View>
              <Text style={styles.big} accessibilityLabel={`${formatMoney(result.safeToday)} safe to spend today`}>{formatMoney(result.safeToday)}</Text>
              <Text style={styles.caption}>safe to spend today</Text>
            </View>
            <Text style={styles.days}>{result.daysLeft} {result.daysLeft === 1 ? 'day' : 'days'} left</Text>
          </View>
          <Text style={styles.line}>{potLine(result)}</Text>
          <TouchableOpacity style={styles.link} onPress={() => setExplaining(true)} accessibilityRole="button">
            <Text style={styles.linkText}>How this is worked out</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <View>
            <Text style={styles.big}>{formatMoney(result.spent)}</Text>
            <Text style={styles.caption}>spent this {periodNoun(result.period)}</Text>
          </View>
          <Text style={styles.line}>{budgetInvite(result, salarySource)}</Text>
          <Button title="Set a budget" onPress={() => navigation.navigate('Money')} />
        </>
      )}

      {voyage && voyage.rawSea === 'storm_warning' ? (
        <View style={[styles.alertCard, { borderColor: `${colors.alert}66`, backgroundColor: `${colors.alert}14` }]}>
          <Text style={styles.cardTitle}>{gentle ? 'Heads up' : 'Storm warning'}</Text>
          <Text style={styles.line}>{gentle ? "90% of this period's budget is used." : "90% of this month's budget is used."}</Text>
          <Button title="Adjust the budget" variant="secondary" onPress={() => navigation.navigate('Money')} />
        </View>
      ) : null}
      {stage.rescue.offer ? (
        <View style={[styles.alertCard, { borderColor: `${colors.alert}66`, backgroundColor: `${colors.alert}14` }]}>
          <Text style={styles.cardTitle}>This period&apos;s budget is used up</Text>
          <Text style={styles.line}>Nothing is lost. There are a few gentle ways to carry on.</Text>
          <Button title="Choose how to carry on" variant="secondary" onPress={() => stage.rescue.setOpen(true)} />
        </View>
      ) : null}

      <View style={styles.chips}>
        {holes.length > 0 ? (
          <View style={[styles.chip, { backgroundColor: `${colors.good}22` }]}>
            <Text style={[styles.chipText, { color: colors.good }]}>{holes.length} {holes.length === 1 ? 'loan' : 'loans'} · {patched}% patched</Text>
          </View>
        ) : voyage ? (
          <View style={[styles.chip, { backgroundColor: `${colors.good}22` }]}><Text style={[styles.chipText, { color: colors.good }]}>No loans. Smooth sailing</Text></View>
        ) : null}
        {waiting.count > 0 ? (
          <TouchableOpacity style={[styles.chip, { backgroundColor: colors.gold }]} onPress={() => setSorting(true)} accessibilityRole="button"
            accessibilityLabel={`${waiting.count} ${sortTitle}. Sort them.`}>
            <Text style={[styles.chipText, { color: colors.onGold }]}>{waiting.count} to sort</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  )

  return (
    <View style={styles.screen}>
      {focused ? <StatusBar style="light" /> : null}
      {voyage ? (
        <VoyageScene ref={sceneRef} state={voyage} config={stage.config} paused={!focused || covered}
          onDone={stage.onSceneDone} style={StyleSheet.absoluteFill} />
      ) : null}

      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topRow} pointerEvents="box-none">
          <View style={styles.topLeft} pointerEvents="none">
            <Text style={styles.date}>{longDay(now)}</Text>
            {voyage ? <View style={styles.pill}><Text style={styles.pillText}>{voyage.tierName} · tier {voyage.tier} of 10</Text></View> : null}
            {stage.salvage ? <View style={styles.pill}><Text style={styles.pillText}>Salvage days: a gentle restart</Text></View> : null}
          </View>
          <TouchableOpacity style={styles.gear} onPress={() => navigation.navigate('Settings')} accessibilityRole="button" accessibilityLabel="Settings">
            <Ionicons name="settings-outline" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        {stage.banner ? (
          <View style={styles.banner} accessibilityLiveRegion="polite">
            <View style={styles.bannerText}>
              <Text style={styles.bannerTitle}>{stage.banner.title}</Text>
              <Text style={styles.bannerBody}>{stage.banner.body}</Text>
            </View>
            <TouchableOpacity onPress={stage.dismissBanner} accessibilityRole="button" accessibilityLabel="Close message" style={styles.bannerClose}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <VoyageSheet peek={peek} expanded={expanded} onExpandedChange={setExpanded}>
        <View style={styles.body}>
          {notes.map(n => <Text key={n} style={styles.muted}>{n}</Text>)}
          {!setupDone && !voyageLater ? (
            <View style={styles.prompt}>
              <Text style={styles.promptTitle}>Set up your voyage</Text>
              <Text style={styles.promptText}>Tell Outspend about your budget, loans and savings, and your boat grows as your money does. It takes a few minutes and stays on this phone.</Text>
              <View style={styles.promptButtons}>
                <Button title="Set up" onPress={() => setVoyageSetup(true)} style={styles.flex} />
                <Button title="Later" variant="ghost" onPress={dismissVoyage} />
              </View>
            </View>
          ) : null}

          {askForAccounts ? (
            <View style={styles.prompt}>
              <Text style={styles.promptTitle}>Set up your banks and cards first</Text>
              <Text style={styles.promptText}>Each payment then goes to the right account by itself.</Text>
              <View style={styles.promptButtons}>
                <Button title="Set up" onPress={() => setSettingUp(true)} style={styles.flex} />
                <Button title="Later" variant="ghost" onPress={dismissSetup} />
              </View>
            </View>
          ) : null}

          {notifNudge && !askForAccounts ? (
            <View style={styles.prompt}>
              <Text style={styles.promptTitle}>{notifNudge.kind === 'lost' ? 'Payment notifications are off' : 'Catch small payments'}</Text>
              <Text style={styles.promptText}>
                {notifNudge.kind === 'lost'
                  ? 'Outspend can no longer see payment notifications, so small payments may be missed. Turn it back on in settings.'
                  : 'Banks are stopping texts for small payments. Outspend can read your payment apps’ notifications instead, on this phone only.'}
              </Text>
              <View style={styles.promptButtons}>
                <Button title={notifNudge.kind === 'lost' ? 'Turn on' : 'See how'} onPress={() => setShowNotif(true)} style={styles.flex} />
                <Button title="Later" variant="ghost" onPress={dismissNotif} />
              </View>
            </View>
          ) : null}

          {waiting.count > 0 ? (
            <TouchableOpacity style={styles.waiting} onPress={() => setSorting(true)} accessibilityRole="button"
              accessibilityLabel={`${waiting.count} ${sortTitle}. Sort them.`}>
              <View style={styles.badge}><Text style={styles.badgeText}>{waiting.count}</Text></View>
              <View style={styles.flex}>
                <Text style={styles.waitingTitle}>{sortTitle}</Text>
                <Text style={styles.waitingSub}>Sort them in a few swipes</Text>
              </View>
              <Ionicons name="chevron-forward-outline" size={20} color={colors.onGold} />
            </TouchableOpacity>
          ) : null}

          {ios ? (
            <View style={styles.prompt}>
              <View style={styles.promptButtons}>
                <Button title="Paste bank message" onPress={pasteAndOffer} style={styles.flex} />
                <Button title="Help" variant="ghost" onPress={() => setShowHelp(true)} />
              </View>
            </View>
          ) : null}

          {candidate ? (
            <View style={styles.prompt}>
              <Text style={styles.promptTitle}>Is {candidate.merchant} your salary?</Text>
              <Text style={styles.promptText}>
                If yes, each spending period starts on the day it arrives, so your income and savings match your real pay period instead of the calendar month.
              </Text>
              <View style={styles.promptButtons}>
                <Button title="Yes, it is" onPress={async () => { await confirmSalarySource(candidate.merchant); bumpPrefs() }} style={styles.flex} />
                <Button title="No" variant="ghost" onPress={async () => { await dismissSalaryCandidate(candidate.merchant); bumpPrefs() }} />
              </View>
            </View>
          ) : null}

          {payday ? <ListRow icon="calendar-outline" title={payday} /> : null}

          {holes.length > 0 ? (
            <View>
              <Text style={styles.section} accessibilityRole="header">Loans Mistri is patching</Text>
              {holes.map(h => (
                <ListRow key={h.id} icon="construct-outline" title={h.lender || 'Loan'}
                  subtitle={`${Math.round(h.patchProgress * 100)}% paid${h.emi > 0 ? ` · EMI ${formatMoney(h.emi)}` : ''}${h.estimated ? ' · estimated' : ''}`}
                  onPress={() => navigation.navigate('Money')} />
              ))}
              {voyage && voyage.hiddenHoles > 0 ? <Text style={styles.muted}>And {voyage.hiddenHoles} more in Money.</Text> : null}
            </View>
          ) : null}

          {recurring ? (
            <TouchableOpacity style={styles.prompt} onPress={() => navigation.navigate('Money')} accessibilityRole="button"
              accessibilityLabel={`${recurring.title}. ${recurring.detail} Open Money.`}>
              <Text style={styles.promptTitle}>{recurring.title}</Text>
              <Text style={styles.promptText}>{recurring.detail}</Text>
            </TouchableOpacity>
          ) : null}

          {due.map(d => (
            <ListRow key={d.key} icon="repeat-outline" iconColor={d.overdue ? colors.alert : undefined} title={d.title} subtitle={d.text}
              accessibilityLabel={`${d.title}. ${d.text}. Open record.`}
              trailing={<Ionicons name="chevron-forward-outline" size={20} color={colors.mute} />}
              onPress={() => setOpenRecord(d.recordId)} />
          ))}

          <View>
            <View style={styles.sectionRow}>
              <Text style={styles.section} accessibilityRole="header">Today&apos;s spends</Text>
              <Text style={styles.total}>{formatMoney(result.spentTodayTotal)}</Text>
            </View>
            {result.available && result.billsPaidToday > 0 ? (
              <Text style={styles.muted}>Includes {formatMoney(result.billsPaidToday)} of bills, which are not taken from today&apos;s share.</Text>
            ) : null}
            {spends.length === 0 ? (
              <Text style={styles.empty}>
                {hasAny ? 'Nothing spent today so far.' : ios
                  ? 'No transactions yet. Paste a bank message above, or add one with the + button.'
                  : 'No transactions yet. Bank SMS are picked up automatically. You can also add one with the + button, by typing or speaking.'}
              </Text>
            ) : spends.map(({ t, amount }) => (
              <ListRow key={t.id} icon={categoryIcon(t.category)} title={t.merchant}
                subtitle={[
                  [clockTime(t.timestamp), t.category && categoryLabel(t.category), t.my_share !== null && t.my_share !== undefined && 'your share'].filter(Boolean).join(', '),
                  t.notes,
                ].filter(Boolean).join('\n')}
                trailing={`${amount < 0 ? '+' : ''}${formatMoney(amount, t.currency)}`}
                trailingColor={amount < 0 ? colors.good : undefined}
                onPress={() => setSelected(byId.get(t.id))} />
            ))}
          </View>

          <ListRow icon="pie-chart-outline" title="All charts and reports" subtitle="Spending by category, trends and the PDF report"
            trailing={<Ionicons name="chevron-forward-outline" size={20} color={colors.mute} />}
            onPress={() => navigation.navigate('Analytics', { charts: true })} />
        </View>
      </VoyageSheet>

      {settingUp ? <AccountSetup onClose={() => setSettingUp(false)} /> : null}
      {voyageSetup ? <VoyageSetup onClose={() => setVoyageSetup(false)} /> : null}
      {showNotif ? <NotificationAccessSheet enabled={notif.enabled} onClose={() => { setShowNotif(false); notif.refresh() }} /> : null}

      <Sort visible={sorting} onClose={() => setSorting(false)} txs={txs} />
      {stage.rescue.open ? (
        <RescueSheet visible options={stage.rescue.options} onPick={stage.rescue.pick} onClose={() => stage.rescue.setOpen(false)} />
      ) : null}
      {result.available ? (
        <Sheet visible={explaining} onClose={() => setExplaining(false)} title="How this is worked out">
          {workingSteps(result).map(step => (
            <View key={step.title} style={styles.step}>
              <Text style={styles.stepTitle} accessibilityRole="header">{step.title}</Text>
              <Text style={styles.muted}>{step.hint}</Text>
              {step.rows.map(r => (
                <View key={r.label} style={[styles.sumRow, r.strong && styles.sumTotal]} accessible
                  accessibilityLabel={`${r.sign === '-' ? 'minus ' : ''}${r.label}, ${r.value}`}>
                  <Text style={styles.sumSign}>{r.sign}</Text>
                  <Text style={[styles.sumLabel, r.strong && styles.sumStrong]}>{r.label}</Text>
                  <Text style={[styles.sumValue, r.strong && styles.sumStrong]}>{r.value}</Text>
                </View>
              ))}
            </View>
          ))}
          <Text style={styles.muted}>The numbers update as you spend. A new period starts fresh.</Text>
        </Sheet>
      ) : null}

      <TransactionForm visible={!!pendingSalary} title="Add your salary" initial={{ type: 'CREDIT', merchant: pendingSalary ? pendingSalary.merchant : '' }} cashChoices
        onClose={clearPendingSalary} onSave={async (v, meta) => { await saveNewEntry(v, { source: 'MANUAL', ...meta }); clearPendingSalary(); afterChange().catch(() => {}) }} />
      {selected ? <TransactionDetail transaction={selected} onClose={() => setSelected(null)} onDelete={requestDelete} /> : null}
      {openRecord ? <RecordPage recordId={openRecord} onClose={() => setOpenRecord(null)} /> : null}
      {showHelp ? <HowToCapture onClose={() => setShowHelp(false)} /> : null}
      {undoBar}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: '#121129' },
  flex: { flex: 1 },
  // The date, the boat's name and any message float over the scene, in light text.
  top: { position: 'absolute', left: spacing.xl, right: spacing.xl, gap: spacing.sm },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  topLeft: { gap: spacing.xs, flexShrink: 1 },
  date: { ...type.bodyLargeBold, color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  pill: { alignSelf: 'flex-start', backgroundColor: 'rgba(23,22,59,0.38)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  pillText: { ...type.bodyBold, color: '#FFFFFF' },
  gear: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  bannerText: { flex: 1 },
  bannerTitle: { ...type.bodyBold, color: colors.ink },
  bannerBody: { ...type.body, color: colors.mute },
  bannerClose: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  // What shows when the sheet is down: the number, one line, the chips.
  peek: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
  peekRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  big: { ...type.display, color: colors.ink, fontVariant: ['tabular-nums'] },
  caption: { ...type.body, color: colors.mute },
  days: { ...type.bodyBold, color: colors.mute },
  line: { ...type.body, color: colors.mute },
  link: { minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { ...type.bodyBold, color: colors.primary, textDecorationLine: 'underline' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { borderRadius: radius.lg, paddingHorizontal: spacing.md, minHeight: 40, justifyContent: 'center' },
  chipText: { ...type.bodyBold },
  alertCard: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: spacing.xs },
  cardTitle: { ...type.bodyBold, color: colors.ink },
  body: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.lg },
  waiting: { minHeight: 64, borderRadius: radius.lg, backgroundColor: colors.gold, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  badge: { minWidth: 40, minHeight: 40, borderRadius: radius.lg, backgroundColor: colors.onGold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs },
  badgeText: { ...type.title, color: colors.gold },
  waitingTitle: { ...type.bodyBold, color: colors.onGold },
  waitingSub: { ...type.body, color: colors.onGold },
  prompt: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: spacing.lg, gap: spacing.sm },
  promptTitle: { ...type.bodyLargeBold, color: colors.ink },
  promptText: { ...type.body, color: colors.mute },
  promptButtons: { flexDirection: 'row', gap: spacing.sm },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md },
  section: { ...type.title, color: colors.ink, flexShrink: 1 },
  total: { ...type.bodyLargeBold, color: colors.ink, fontVariant: ['tabular-nums'] },
  step: { gap: spacing.xs, marginBottom: spacing.lg },
  stepTitle: { ...type.title, color: colors.ink },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, paddingVertical: spacing.xs },
  sumTotal: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: spacing.xs },
  sumSign: { ...type.bodyBold, color: colors.mute, width: 16, textAlign: 'center' },
  sumLabel: { ...type.body, color: colors.ink, flex: 1 },
  sumValue: { ...type.body, color: colors.ink, fontVariant: ['tabular-nums'] },
  sumStrong: { ...type.bodyBold },
  muted: { ...type.caption, color: colors.mute, marginTop: spacing.xs },
  empty: { ...type.body, color: colors.mute, paddingVertical: spacing.lg },
}))

// Safe to spend needs the whole history (salary, bills and refunds), so there is no date window.
const enhance = withObservables([], () => ({
  accounts: observeAccounts(),
  cards: observeCards(),
  txs: observeLiveTransactions(),
  budgets: observeBudgets(),
  goals: observeGoals(),
  subscriptions: observeSubscriptions(),
  loans: observeLoans(),
  assets: observeAssets(),
  passRecords: observePassRecords(),
  passLegs: observePassLegs(),
}))

export default enhance(Today)
