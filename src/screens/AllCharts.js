import React, { useMemo, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity, Modal, Alert, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PieChart, BarChart } from 'react-native-gifted-charts'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { formatMoney } from '../services/Analytics'
import { makePeriod, periodLabel, runRate, trendFor, categoryTrendFor, analyzePeriod } from '../services/Insights'
import { OVERALL } from '../services/Budgets'
import { exportPeriodReport } from '../services/ExportService'
import { categoryChartColor } from '../services/ActivityView'
import { periodKindNotes } from '../services/KindView'
import { categoryLabel } from '../constants/categories'
import { col } from '../data/util'
import { Button, Chip, EmptyState } from '../components/ui'
import { HBar, MiniBars, Pill } from '../components/charts'
import { ListRow } from '../components/kit'
import useReduceMotion from '../components/useReduceMotion'
import TransactionDetail from '../components/TransactionDetail'
import useDeleteWithUndo from '../components/useDeleteWithUndo'
import { formatDate } from '../utils/format'

const TIME_LABELS = { morning: 'Morning (5–12)', afternoon: 'Afternoon (12–5)', evening: 'Evening (5–9)', night: 'Night (9–5)' }

const Card = ({ title, children }) => {
  const styles = useStyles()
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.cardTitle} accessibilityRole="header">{title}</Text> : null}
      {children}
    </View>
  )
}

// For spending, up is bad and down is good. The word carries the meaning, the color only repeats it.
const Delta = ({ pct }) => {
  const { colors } = useTheme()
  if (pct === null || pct === undefined) return null
  const text = pct === 0 ? 'No change' : `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}%`
  return <Pill text={text} color={pct === 0 ? colors.mute : pct > 0 ? colors.alert : colors.good} />
}

const Charts = ({ txs, budgets, period, mode, basePeriod, now, onOpen }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const [trendMonths, setTrendMonths] = useState(6)
  const a = useMemo(() => analyzePeriod(txs, period, now), [txs, period, now])
  // The old Home chart: the seven days ending today, whatever period is picked.
  const lastSeven = useMemo(() => {
    const d = new Date(now)
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6).getTime()
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
    return analyzePeriod(txs, { mode: 'WEEK', start, end }, now)
  }, [txs, now])
  const trendBase = useMemo(() => (mode === 'WEEK' ? makePeriod('MONTH', now) : basePeriod), [mode, basePeriod, now])
  const trend = useMemo(() => trendFor(txs, trendBase, trendMonths), [txs, trendBase, trendMonths])
  const catTrend = useMemo(() => categoryTrendFor(txs, trendBase, trendMonths, 5), [txs, trendBase, trendMonths])
  const cap = budgets.find(b => b.category === OVERALL)
  const rate = runRate(a.total, period, now)
  const label = period.mode === 'WEEK' ? 'last week' : period.mode === 'CYCLE' ? 'last cycle' : 'last month'
  const color = (name) => categoryChartColor(name, colors.chart)

  const share = async () => {
    try { await exportPeriodReport(period) } catch { Alert.alert('Could not create the report', 'Please try again.') }
  }

  const kindNotes = periodKindNotes(txs, period)
  if (a.total === 0 && a.income === 0 && kindNotes.length === 0) {
    return <EmptyState title={`Nothing recorded for ${periodLabel(period)}`} hint="Expenses captured from SMS or added by hand will show up here." />
  }

  const maxTime = Math.max(...Object.values(a.patterns.timeOfDay), 1)
  const axis = {
    roundedTop: true, hideRules: true, noOfSections: 3, yAxisThickness: 0, xAxisThickness: 0, height: 110, isAnimated: false,
    yAxisTextStyle: styles.axisText, xAxisLabelTextStyle: styles.axisText,
  }

  return (
    <>
      <Card>
        <Text style={styles.big}>{formatMoney(a.total)}</Text>
        <View style={styles.row}>
          <Delta pct={a.deltaPct} />
          <Text style={styles.sub}>  vs {label} ({formatMoney(a.prevTotal)})</Text>
        </View>
        <View style={styles.stats}>
          <View style={styles.stat}><Text style={styles.statLabel}>Income</Text><Text style={[styles.statValue, { color: colors.good }]}>{formatMoney(a.income)}</Text></View>
          <View style={styles.stat}><Text style={styles.statLabel}>Saved</Text><Text style={styles.statValue}>{a.income > 0 ? `${a.savingsRate}%` : '—'}</Text></View>
          <View style={styles.stat}><Text style={styles.statLabel}>Per day</Text><Text style={styles.statValue}>{formatMoney(Math.round(a.avgPerDay))}</Text></View>
        </View>
        {rate ? (
          <Text style={styles.sub}>
            At this pace you will spend {formatMoney(Math.round(rate.projected))} this {period.mode === 'CYCLE' ? 'pay cycle' : 'month'}
            {cap ? (rate.projected > cap.amount ? `, ${formatMoney(Math.round(rate.projected - cap.amount))} over your ${formatMoney(cap.amount)} budget.` : `, within your ${formatMoney(cap.amount)} budget.`) : '.'}
          </Text>
        ) : null}
        {a.busiest ? <Text style={styles.sub}>Busiest day: {formatDate(a.busiest.start)} ({formatMoney(a.busiest.amount)})</Text> : null}
        {kindNotes.map(n => <Text key={n.key} style={styles.sub}>{n.text}</Text>)}
      </Card>

      {a.foreign > 0 ? (
        <Text style={[styles.sub, styles.note]}>
          {a.foreign} transaction{a.foreign === 1 ? '' : 's'} in another currency {a.foreign === 1 ? 'is' : 'are'} not included in these totals.
        </Text>
      ) : null}

      <Card title="Cash flow">
        <HBar label="Income" value={formatMoney(a.income)} ratio={Math.max(a.income, a.total) > 0 ? a.income / Math.max(a.income, a.total) : 0} />
        <HBar label="Spent" value={formatMoney(a.total)} ratio={Math.max(a.income, a.total) > 0 ? a.total / Math.max(a.income, a.total) : 0} color={colors.alert} />
        <Text style={[styles.sub, { color: a.net >= 0 ? colors.good : colors.alert }]}>
          {a.net >= 0 ? `You kept ${formatMoney(a.net)}` : `You spent ${formatMoney(-a.net)} more than you earned`}
        </Text>
      </Card>

      {a.categories.length > 0 && (
        <Card title="Where it went">
          <View style={styles.center}>
            <PieChart
              donut innerRadius={55} radius={85}
              data={a.categories.map(c => ({ value: c.amount, color: color(c.name) }))}
              innerCircleColor={colors.surface}
              centerLabelComponent={() => <Text style={styles.donutLabel}>{formatMoney(a.total)}</Text>}
            />
          </View>
          <View style={styles.legend}>
            {a.categories.map(c => (
              <HBar
                key={c.name}
                label={`${categoryLabel(c.name)}, ${Math.round((c.amount / a.total) * 100)}%`}
                value={formatMoney(c.amount)}
                ratio={c.amount / a.categories[0].amount}
                color={color(c.name)}
                right={c.deltaPct === null ? `New since ${label}` : `${c.deltaPct > 0 ? '+' : ''}${c.deltaPct}% vs ${label} (${formatMoney(c.prev)})`}
              />
            ))}
          </View>
        </Card>
      )}

      {(a.movers.up.length > 0 || a.movers.down.length > 0) && (
        <Card title="Biggest movers">
          {a.movers.up.map(m => (
            <View key={`u${m.name}`} style={styles.moverRow}>
              <Text style={styles.moverName}>{categoryLabel(m.name)}</Text>
              <Text style={[styles.moverValue, { color: colors.alert }]}>{formatMoney(m.delta)} more</Text>
            </View>
          ))}
          {a.movers.down.map(m => (
            <View key={`d${m.name}`} style={styles.moverRow}>
              <Text style={styles.moverName}>{categoryLabel(m.name)}</Text>
              <Text style={[styles.moverValue, { color: colors.good }]}>{formatMoney(-m.delta)} less</Text>
            </View>
          ))}
        </Card>
      )}

      <Card title="Day by day">
        <BarChart
          {...axis}
          data={a.daily.map(d => ({ value: d.amount, label: period.mode === 'WEEK' ? d.label : (d.day % 5 === 1 ? String(d.day) : ''), frontColor: a.busiest && d.start === a.busiest.start ? colors.alert : colors.primary }))}
          barWidth={period.mode === 'WEEK' ? 24 : 6}
          spacing={period.mode === 'WEEK' ? 14 : 3}
        />
        {a.busiest ? <Text style={styles.sub}>The highlighted bar is the busiest day, {formatDate(a.busiest.start)}.</Text> : null}
      </Card>

      <Card title="Last 7 days">
        <BarChart
          {...axis}
          data={lastSeven.daily.map(d => ({ value: Math.max(d.amount, 0), label: d.label, frontColor: colors.primary }))}
          barWidth={24}
          spacing={14}
        />
        <Text style={styles.sub}>{formatMoney(lastSeven.total)} spent in the 7 days ending today.</Text>
      </Card>

      <Card title="Spending patterns">
        <HBar label="Weekdays" value={formatMoney(a.patterns.weekday)} ratio={(100 - a.patterns.weekendShare) / 100} color={colors.chart[4]} />
        <HBar label="Weekends" value={formatMoney(a.patterns.weekend)} ratio={a.patterns.weekendShare / 100} color={colors.chart[1]} right={`${a.patterns.weekendShare}% of spending happens on weekends`} />
        <Text style={styles.subTitle}>Time of day</Text>
        {Object.entries(a.patterns.timeOfDay).map(([k, v]) => (
          <HBar key={k} label={TIME_LABELS[k]} value={formatMoney(v)} ratio={v / maxTime} color={colors.chart[4]} />
        ))}
        <Text style={styles.sub}>
          Small purchases (under {formatMoney(a.patterns.small.threshold)}): {a.patterns.small.count} totalling {formatMoney(a.patterns.small.total)}, {a.patterns.small.share}% of spending.
        </Text>
      </Card>

      {a.top.length > 0 && (
        <Card title="Top expenses">
          {a.top.map(t => (
            <ListRow key={t.id} title={t.merchant} subtitle={`${formatDate(t.timestamp)}, ${categoryLabel(t.category)}`} trailing={formatMoney(t.amount)} onPress={() => onOpen(t.id)} />
          ))}
        </Card>
      )}

      <Card title="Trend">
        <View style={styles.row}>
          <Chip label="6 months" selected={trendMonths === 6} onPress={() => setTrendMonths(6)} />
          <Chip label="12 months" selected={trendMonths === 12} onPress={() => setTrendMonths(12)} />
        </View>
        <BarChart
          {...axis}
          data={trend.map((m, i) => ({ value: m.total, label: m.label, frontColor: i === trend.length - 1 ? colors.primary : colors.chart[5] }))}
          barWidth={trendMonths === 6 ? 28 : 14}
          spacing={trendMonths === 6 ? 14 : 8}
        />
        {catTrend.map(c => (
          <View key={c.name} style={styles.sparkRow}>
            <Text style={styles.sparkName} numberOfLines={1}>{categoryLabel(c.name)}</Text>
            <MiniBars values={c.values} color={color(c.name)} />
          </View>
        ))}
      </Card>

      <Button title="Share report (PDF)" onPress={share} />
    </>
  )
}

/** The full analysis of the period picked in Insights, as a full-screen modal. */
export default function AllCharts({ onClose, ...props }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()
  const [opened, setOpened] = useState(null)
  const [requestDelete, undoBar] = useDeleteWithUndo()

  const open = async (id) => {
    try { setOpened(await col('transactions').find(id)) } catch { /* deleted meanwhile */ }
  }

  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.back} accessibilityRole="button" accessibilityLabel="Close all charts">
            <Ionicons name="arrow-back-outline" size={24} color={colors.ink} />
          </TouchableOpacity>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle} accessibilityRole="header">All charts</Text>
            <Text style={styles.sub}>{periodLabel(props.period)}</Text>
          </View>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 80 }]}>
          <Charts {...props} onOpen={open} />
        </ScrollView>
        {opened ? <TransactionDetail transaction={opened} onClose={() => setOpened(null)} onDelete={requestDelete} /> : null}
        {undoBar}
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  headerText: { flex: 1 },
  headerTitle: { ...type.title, color: colors.ink },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, padding: spacing.lg, marginBottom: spacing.lg, overflow: 'hidden' },
  cardTitle: { ...type.title, color: colors.ink, marginBottom: spacing.md },
  subTitle: { ...type.bodyBold, color: colors.ink, marginTop: spacing.sm, marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  big: { ...type.display, color: colors.ink, fontVariant: ['tabular-nums'] },
  sub: { ...type.caption, color: colors.mute, marginTop: spacing.xs },
  note: { marginBottom: spacing.md },
  stats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.md, marginBottom: spacing.sm, gap: spacing.sm },
  stat: { flexGrow: 1 },
  statLabel: { ...type.caption, color: colors.mute },
  statValue: { ...type.bodyLargeBold, color: colors.ink, marginTop: 2 },
  center: { alignItems: 'center' },
  donutLabel: { ...type.bodyBold, color: colors.ink },
  legend: { marginTop: spacing.lg },
  moverRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', paddingVertical: spacing.sm },
  moverName: { ...type.body, color: colors.ink },
  moverValue: { ...type.bodyBold },
  axisText: { color: colors.mute, fontSize: 10 },
  sparkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
  sparkName: { ...type.caption, color: colors.ink, flex: 1, marginRight: spacing.sm },
}))
