// Activity > Insights: the short view of a period. The full analysis lives in AllCharts.
import React, { useMemo, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { formatMoney } from '../services/Analytics'
import { makePeriod, shiftPeriod, periodLabel, isCurrentPeriod, analyzePeriod } from '../services/Insights'
import { resolveMonthPeriod } from '../services/PayCycle'
import { peekSettings } from '../services/Settings'
import { comparePeriod, buildStory } from '../services/Story'
import { findLeaks } from '../services/Leaks'
import { categoryChartColor, spentHeading, comparisonText, leakText, storySlides, storyButtonLabel, storyTitle } from '../services/ActivityView'
import { col, toPlain, watch } from '../data/util'
import { observeBudgets } from '../data/budgets'
import { Button, EmptyState } from '../components/ui'
import { SegmentedControl } from '../components/kit'
import AllCharts from './AllCharts'
import { periodKindNotes } from '../services/KindView'
import { categoryLabel, UNCATEGORIZED, NO_INCOME_CATEGORY } from '../constants/categories'
import Story from './Story'
import CategoryItems from '../components/activity/CategoryItems'

/** transactions: all non-deleted rows (history is needed for comparisons and leaks). */
const Insights = ({ transactions, budgets, subscriptions, now, chartsToken = null }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const [mode, setMode] = useState('MONTH')
  const [offset, setOffset] = useState(0) // how many periods back from the current one
  // A new chartsToken (a link asking for All charts) opens them; the user's own choice then wins.
  const [chartsPick, setChartsPick] = useState({ token: null, open: false })
  const chartsOpen = chartsPick.token === chartsToken ? chartsPick.open : chartsToken !== null
  const setChartsOpen = (open) => setChartsPick({ token: chartsToken, open })
  const [storyOpen, setStoryOpen] = useState(false)
  const [openCat, setOpenCat] = useState(null) // { name, label, income }

  const plain = useMemo(() => transactions.map(toPlain), [transactions])
  const plainSubs = useMemo(() => subscriptions.map(toPlain), [subscriptions])
  const plainBudgets = useMemo(() => budgets.map(toPlain), [budgets])
  const earliest = useMemo(() => plain.reduce((min, t) => Math.min(min, t.timestamp), now), [plain, now])

  // "Month" is the pay cycle once a salary source is confirmed. The period is worked out here, from
  // the transactions, because cycle boundaries are the salary credits themselves.
  const salarySource = peekSettings().salarySource
  const basePeriod = useMemo(
    () => (mode === 'WEEK' ? makePeriod('WEEK', now) : resolveMonthPeriod(now, salarySource, plain, (ts) => makePeriod('MONTH', ts), now)),
    [plain, mode, now, salarySource]
  )
  const period = useMemo(() => { let p = basePeriod; for (let i = 0; i < offset; i++) p = shiftPeriod(p, -1); return p }, [basePeriod, offset])
  const canGoBack = shiftPeriod(period, -1).end > earliest
  const current = isCurrentPeriod(period, now)

  const a = useMemo(() => analyzePeriod(plain, period, now), [plain, period, now])
  const change = useMemo(() => comparisonText(comparePeriod(plain, period, now), now), [plain, period, now])
  const leak = useMemo(() => leakText(findLeaks(plain, period, { subscriptions: plainSubs, now }).headline), [plain, period, plainSubs, now])
  const slides = useMemo(() => storySlides(buildStory(plain, period, { now }), now), [plain, period, now])

  const kindNotes = useMemo(() => periodKindNotes(plain, period), [plain, period])
  const empty = a.total === 0 && a.income === 0 && kindNotes.length === 0
  const arrow = (icon, label, enabled, onPress) => (
    <TouchableOpacity onPress={onPress} disabled={!enabled} style={[styles.arrow, !enabled && styles.arrowOff]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !enabled }}>
      <Ionicons name={icon} size={22} color={colors.ink} />
    </TouchableOpacity>
  )

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <SegmentedControl
        accessibilityLabel="Period length"
        options={[{ value: 'WEEK', label: 'Week' }, { value: 'MONTH', label: salarySource ? 'Pay cycle' : 'Month' }]}
        value={mode}
        onChange={(m) => { setMode(m); setOffset(0) }}
      />
      <View style={styles.periodRow}>
        {arrow('chevron-back-outline', 'Previous period', canGoBack, () => setOffset(offset + 1))}
        <Text style={styles.periodLabel}>{periodLabel(period)}</Text>
        {arrow('chevron-forward-outline', 'Next period', !current && offset > 0, () => setOffset(Math.max(0, offset - 1)))}
      </View>

      {empty ? (
        <EmptyState title={`Nothing recorded for ${periodLabel(period)}`} hint="Expenses captured from SMS or added by hand will show up here." />
      ) : (
        <>
          <View accessible>
            <Text style={styles.heading}>{spentHeading(period, now)}</Text>
            <Text style={styles.total}>{formatMoney(a.total)}</Text>
            <Text style={[styles.change, { color: colors[change.tone] }]}>{change.text}</Text>
          </View>
          {kindNotes.map(n => <Text key={n.key} style={styles.note}>{n.text}</Text>)}

          {a.foreign > 0 ? (
            <Text style={styles.note}>
              {a.foreign} transaction{a.foreign === 1 ? '' : 's'} in another currency {a.foreign === 1 ? 'is' : 'are'} not included in these totals.
            </Text>
          ) : null}

          {a.categories.length > 0 ? (
            <View>
              <View style={styles.stack} accessible accessibilityRole="image" accessibilityLabel="Share of spending by category, listed below">
                {a.categories.map(c => <View key={c.name} style={{ flex: c.amount, backgroundColor: categoryChartColor(c.name, colors.chart) }} />)}
              </View>
              {a.categories.map(c => (
                <TouchableOpacity key={c.name} style={styles.catRow} accessibilityRole="button" accessibilityLabel={`${categoryLabel(c.name)}, ${formatMoney(c.amount)}. Show all items`}
                  onPress={() => setOpenCat({ name: c.name, label: categoryLabel(c.name), income: false })}>
                  <View style={[styles.swatch, { backgroundColor: categoryChartColor(c.name, colors.chart) }]} />
                  <Text style={styles.catName}>{categoryLabel(c.name)}</Text>
                  <Text style={styles.catShare}>{a.total > 0 ? `${Math.round((c.amount / a.total) * 100)}%` : ''}</Text>
                  <Text style={styles.catAmount}>{formatMoney(c.amount)}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.mute} />
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </>
      )}

      {a.incomeCategories.length > 0 ? (
        <View>
          <Text style={styles.heading} accessibilityRole="header">Income by category, {formatMoney(a.income)}</Text>
          {a.incomeCategories.map(c => {
            const label = c.name === UNCATEGORIZED ? NO_INCOME_CATEGORY : categoryLabel(c.name)
            return (
              <TouchableOpacity key={c.name} style={styles.catRow} accessibilityRole="button" accessibilityLabel={`${label}, ${formatMoney(c.amount)}. Show all items`}
                onPress={() => setOpenCat({ name: c.name, label, income: true })}>
                <View style={[styles.swatch, { backgroundColor: categoryChartColor(c.name, colors.chart) }]} />
                <Text style={styles.catName}>{label}</Text>
                <Text style={styles.catShare}>{a.income > 0 ? `${Math.round((c.amount / a.income) * 100)}%` : ''}</Text>
                <Text style={styles.catAmount}>{formatMoney(c.amount)}</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.mute} />
              </TouchableOpacity>
            )
          })}
        </View>
      ) : null}

      {leak ? (
        <View style={styles.leak} accessible>
          <Text style={styles.leakTitle}>{leak.title}</Text>
          <Text style={styles.leakBody}>{leak.body}</Text>
        </View>
      ) : null}

      {slides.length > 0 ? (
        <TouchableOpacity onPress={() => setStoryOpen(true)} style={styles.story} accessibilityRole="button">
          <Text style={styles.storyText}>{storyButtonLabel(period, now)}</Text>
        </TouchableOpacity>
      ) : null}

      {/* Offered even for an empty period: the trend and last 7 days stay reachable. */}
      <Button title="All charts" variant="secondary" onPress={() => setChartsOpen(true)} />

      {chartsOpen ? (
        <AllCharts txs={plain} budgets={plainBudgets} period={period} basePeriod={basePeriod} mode={mode} now={now} onClose={() => setChartsOpen(false)} />
      ) : null}
      {openCat ? <CategoryItems title={openCat.label} name={openCat.name} income={openCat.income} txs={plain} period={period} onClose={() => setOpenCat(null)} /> : null}
      {storyOpen && slides.length > 0 ? <Story title={storyTitle(period, now)} slides={slides} onClose={() => setStoryOpen(false)} /> : null}
    </ScrollView>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  periodRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  periodLabel: { ...type.bodyLargeBold, color: colors.ink, flex: 1, textAlign: 'center' },
  arrow: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  arrowOff: { opacity: 0.35 },
  heading: { ...type.body, color: colors.mute },
  total: { ...type.display, color: colors.ink, fontVariant: ['tabular-nums'] },
  change: { ...type.bodyBold },
  note: { ...type.caption, color: colors.mute },
  stack: { flexDirection: 'row', gap: 3, height: 24, borderRadius: radius.sm, overflow: 'hidden', marginBottom: spacing.sm },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  swatch: { width: 12, height: 12, borderRadius: 6 },
  catName: { ...type.body, color: colors.ink, flex: 1 },
  catShare: { ...type.body, color: colors.mute },
  catAmount: { ...type.bodyBold, color: colors.ink, minWidth: 72, textAlign: 'right', fontVariant: ['tabular-nums'] },
  leak: { backgroundColor: colors.soft, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
  leakTitle: { ...type.bodyBold, color: colors.alert },
  leakBody: { ...type.body, color: colors.ink },
  story: { minHeight: 56, borderRadius: radius.xl, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  storyText: { ...type.bodyLargeBold, color: colors.onGold, textAlign: 'center' },
}))

export default withObservables([], () => ({
  budgets: observeBudgets(),
  subscriptions: watch(col('subscriptions').query()),
}))(Insights)
