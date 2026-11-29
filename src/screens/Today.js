import React, { useEffect, useMemo, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity, Pressable, AppState, useWindowDimensions, Platform } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import usePotMotion from '../components/usePotMotion'
import PotCoins from '../components/kit/PotCoins'
import { pasteAndOffer } from '../components/captureFlow'
import HowToCapture from './HowToCapture'
import withObservables from '@nozbe/with-observables'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { HeroHeader, ListRow, Pot } from '../components/kit'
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
  potLine, potShare, budgetInvite, flagNotes, workingRows, paydayLine, todaySpends, periodNoun, longDay, clockTime,
} from '../services/TodayText'
import { peekSettings } from '../services/Settings'
import { afterChange } from '../services/PostChange'
import { confirmSalarySource, dismissSalaryCandidate } from '../data/payCycle'
import { observeBudgets } from '../data/budgets'
import { observeGoals } from '../data/goals'
import { observeSubscriptions } from '../data/subscriptions'
import { recurringCard } from '../services/RecurringView'
import { suggestionsFrom } from '../services/MoneyView'
import { observePassRecords, observePassLegs, fetchPassSummaries } from '../data/pass'
import { dueSoon } from '../services/PassThrough'
import { dueLines } from '../services/PassView'
import RecordPage from '../components/pass/RecordPage'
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

const Today = ({ navigation, txs, budgets, goals, subscriptions, passRecords, passLegs }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const clock = useNow(navigation)
  const [sorting, setSorting] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const ios = Platform.OS === 'ios'
  const [selected, setSelected] = useState(null)
  const [requestDelete, undoBar] = useDeleteWithUndo()
  const { bumpPrefs, pendingSalary, clearPendingSalary } = useApp()

  const { plain, now, result, salarySource, payday, candidate, spends, waiting, recurring, hasAny } = useMemo(() => {
    // A payment saved since the last tick must not look like it is in the future.
    const at = latest(clock)
    const settings = peekSettings()
    const plain = txs.map(toPlain)
    const salary = detectSalary(plain.filter(t => t.type === 'CREDIT' && t.timestamp >= at - 200 * DAY), at)
    const subs = subscriptions.map(toPlain)
    const found = suggestionsFrom(plain, { existing: subs, dismissed: settings.dismissedSubscriptions, now: at })
    return {
      plain,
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

  // N18: coins play only while the pot can actually be seen.
  const focused = useIsFocused()
  const covered = sorting || explaining || showHelp || !!selected || !!openRecord || !!pendingSalary
  const pot = usePotMotion({ visible: focused && !covered, txs: plain, result, salarySource })
  const potWidth = Math.min(250, width - 64)

  let sortTitle = 'Payments to sort'
  if (!waiting.duplicates) sortTitle = waiting.count === 1 ? 'Payment waiting for a name' : 'Payments waiting for a name'
  else if (!waiting.unnamed) sortTitle = waiting.count === 1 ? 'Possible double payment to check' : 'Possible double payments to check'

  return (
    <View style={styles.screen}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <HeroHeader title={longDay(now)} right={
          <TouchableOpacity style={styles.heroButton} onPress={() => navigation.navigate('Settings')} accessibilityRole="button" accessibilityLabel="Settings">
            <Ionicons name="settings-outline" size={22} color={colors.onHero} />
          </TouchableOpacity>
        }>
          {result.available ? (
            <>
              {/* Tapping skips the coins. The amount and its spoken label are always the live ones. */}
              <Pressable style={styles.potTouch} onPress={pot.skip} disabled={!pot.playing} accessible={false}>
                <Pot width={potWidth} level={pot.level} value={formatMoney(result.safeToday)} caption="safe to spend today"
                  motion={pot.playing} twinkle={focused && !covered}
                  accessibilityLabel={`Money pot. ${formatMoney(result.safeToday)} safe to spend today. ${potShare(result)}.`} />
                {pot.playing ? (
                  <PotCoins key={pot.playing.key} kind={pot.playing.kind} count={pot.playing.coins} label={pot.playing.label} width={potWidth} />
                ) : null}
              </Pressable>
              <Text style={styles.heroText}>{potLine(result)}</Text>
              <Text style={styles.heroShare}>{potShare(result)}</Text>
              <TouchableOpacity style={styles.heroLink} onPress={() => setExplaining(true)} accessibilityRole="button">
                <Text style={styles.heroLinkText}>How this is worked out</Text>
              </TouchableOpacity>
            </>
          ) : (
            <View style={styles.invite}>
              {/* The pot is always there. With no budget or salary it is empty and shows what was spent. */}
              <View style={styles.potTouch}>
                <Pot width={potWidth} level={0} value={formatMoney(result.spent)} caption={`spent this ${periodNoun(result.period)}`}
                  accessibilityLabel={`Empty money pot. ${formatMoney(result.spent)} spent this ${periodNoun(result.period)}.`} />
              </View>
              <Text style={styles.heroText}>{budgetInvite(result, salarySource)}</Text>
              <TouchableOpacity style={styles.inviteButton} onPress={() => navigation.navigate('Money')} accessibilityRole="button">
                <Text style={styles.inviteButtonText}>Set a budget</Text>
              </TouchableOpacity>
            </View>
          )}
          {notes.map(n => <Text key={n} style={styles.heroNote}>{n}</Text>)}
        </HeroHeader>

        <View style={styles.body}>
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
      </ScrollView>

      {/* Keeps the status bar on the hero color once the hero scrolls away. */}
      <View style={[styles.statusStrip, { height: insets.top }]} pointerEvents="none" />

      <Sort visible={sorting} onClose={() => setSorting(false)} txs={txs} />
      {result.available ? (
        <Sheet visible={explaining} onClose={() => setExplaining(false)} title="How this is worked out">
          {workingRows(result).map(r => <ListRow key={r.label} title={r.label} trailing={r.value} />)}
          <Text style={styles.muted}>Today&apos;s share is the money there was at the start of today, divided by the days left.</Text>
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
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { paddingBottom: spacing.xxl },
  statusStrip: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.hero },
  heroButton: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: `${colors.onHero}24`, alignItems: 'center', justifyContent: 'center' },
  heroText: { ...type.body, color: colors.onHero, textAlign: 'center' },
  potTouch: { alignSelf: 'center', zIndex: 1 },
  heroShare: { ...type.bodyBold, color: colors.gold, textAlign: 'center' },
  heroNote: { ...type.caption, color: colors.onHero, textAlign: 'center' },
  heroLink: { minHeight: 48, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  heroLinkText: { ...type.bodyBold, color: colors.onHero, textDecorationLine: 'underline' },
  invite: { alignItems: 'stretch', gap: spacing.sm, paddingTop: spacing.lg },
  inviteButton: { minHeight: 48, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: spacing.xxl, borderRadius: radius.xl, backgroundColor: colors.gold, marginTop: spacing.sm },
  inviteButtonText: { ...type.bodyLargeBold, color: colors.onGold },
  body: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.lg },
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
  muted: { ...type.caption, color: colors.mute, marginTop: spacing.xs },
  empty: { ...type.body, color: colors.mute, paddingVertical: spacing.lg },
}))

// Safe to spend needs the whole history (salary, bills and refunds), so there is no date window.
const enhance = withObservables([], () => ({
  txs: observeLiveTransactions(),
  budgets: observeBudgets(),
  goals: observeGoals(),
  subscriptions: observeSubscriptions(),
  passRecords: observePassRecords(),
  passLegs: observePassLegs(),
}))

export default enhance(Today)
