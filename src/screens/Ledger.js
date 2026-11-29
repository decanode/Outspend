// The Activity tab. The route keeps the name "Ledger" so navigate('Ledger', { accountId, token })
// links keep working.
import React, { useMemo, useState } from 'react'
import { View, Text, SectionList, ScrollView, TouchableOpacity, TextInput, Alert } from 'react-native'
import { isPassRow } from '../services/MoneyKind'
import { PASS_ROW_NOTE } from '../services/KindView'
import { useIsFocused } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { Ionicons } from '@expo/vector-icons'
import { Q } from '@nozbe/watermelondb'
import withObservables from '@nozbe/with-observables'
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { categoryInfo, categoryLabel, subOf } from '../constants/categories'
import { observeLiveTransactions, updateTransaction } from '../data/transactions'
import { createRule } from '../data/rules'
import { suggestPattern } from '../services/RuleEngine'
import { formatMoney } from '../services/Analytics'
import { DEFAULT_FILTERS, filterTransactions, hasActiveFilters, spentIn } from '../services/LedgerFilter'
import { periodStart, accountOptions, activeFilterChips, daySections, rowKind, rowSubtitle, chartsLinkToken } from '../services/ActivityView'
import { watch, col } from '../data/util'
import { parseTags } from '../services/Planning'
import { afterChange } from '../services/PostChange'
import askRegularSalary from '../components/askSalary'
import { useApp } from '../AppContext'
import { EmptyState } from '../components/ui'
import { SegmentedControl } from '../components/kit'
import FilterSheet from '../components/activity/FilterSheet'
import HiddenRepeatsSheet from '../components/activity/HiddenRepeatsSheet'
import useNow from '../components/activity/useNow'
import TransactionDetail from '../components/TransactionDetail'
import CategoryPicker from '../components/CategoryPicker'
import useDeleteWithUndo from '../components/useDeleteWithUndo'
import Insights from './Analytics'

const PAGE = 150

const iconFor = (item) => {
  const kind = rowKind(item)
  if (kind === 'cash') return 'cash-outline'
  if (kind === 'transfer') return 'swap-horizontal-outline'
  const { icon } = categoryInfo(item.category)
  return `${icon}-outline`
}

const SwipeAction = ({ side, label, icon, danger, onPress, close }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  // Both label/fill pairs are theme colors whose contrast is tested.
  const foreground = danger ? colors.surface : colors.onPrimary
  return (
    <TouchableOpacity
      onPress={() => { close(); onPress() }}
      accessibilityRole="button"
      style={[styles.action, danger ? styles.actionDanger : styles.actionPrimary, side === 'left' ? styles.actionLeft : styles.actionRight]}
    >
      <Ionicons name={icon} size={20} color={foreground} />
      <Text style={[styles.actionText, { color: foreground }]}>{label}</Text>
    </TouchableOpacity>
  )
}

// `stamp` (updated_at) re-renders the row after an edit: the model object keeps its identity.
const Row = React.memo(function Row({ item, onOpen, onCategory, onDelete }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const incoming = item.type !== 'DEBIT'
  const transfer = rowKind(item) !== 'normal' // dimmed with the muted color, which stays readable
  const amount = `${incoming ? '+' : '-'}${formatMoney(item.amount, item.currency)}`
  const subtitle = rowSubtitle(item)
  return (
    <ReanimatedSwipeable
      friction={2}
      overshootLeft={false}
      overshootRight={false}
      renderLeftActions={(_p, _t, m) => <SwipeAction side="left" label="Category" icon="pricetag-outline" close={m.close} onPress={() => onCategory(item)} />}
      renderRightActions={(_p, _t, m) => <SwipeAction side="right" label="Delete" icon="trash-outline" danger close={m.close} onPress={() => onDelete(item)} />}
    >
      <TouchableOpacity
        onPress={() => onOpen(item)}
        activeOpacity={0.8}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={[item.merchant, amount, subtitle, item.receipt_path ? 'has receipt' : null, item.notes, item.tags].filter(Boolean).join(', ')}
        accessibilityActions={[{ name: 'activate' }, { name: 'category', label: 'Change category' }, { name: 'delete', label: 'Delete' }]}
        onAccessibilityAction={(e) => {
          const name = e.nativeEvent.actionName
          if (name === 'category') onCategory(item)
          else if (name === 'delete') onDelete(item)
          else onOpen(item)
        }}
      >
        <View style={styles.circle}>
          <Ionicons name={iconFor(item)} size={20} color={transfer ? colors.mute : colors.primary} />
        </View>
        <View style={styles.middle}>
          <Text style={[styles.rowTitle, transfer && styles.dim]} numberOfLines={1}>{item.merchant}</Text>
          <Text style={styles.rowSub}>{subtitle}</Text>
          {item.receipt_path ? (
            <View style={styles.receipt}>
              <Ionicons name="receipt-outline" size={12} color={colors.mute} />
              <Text style={styles.rowSub}>Receipt</Text>
            </View>
          ) : null}
          {item.notes ? <Text style={styles.notes} numberOfLines={1}>{item.notes}</Text> : null}
          {item.tags ? <Text style={styles.rowSub}>{item.tags.split(',').map(t => `#${t}`).join(' ')}</Text> : null}
        </View>
        <Text style={[styles.amount, incoming && styles.incoming, transfer && styles.dim]}>{amount}</Text>
      </TouchableOpacity>
    </ReanimatedSwipeable>
  )
})

const Activity = ({ transactions, accounts, cards, hidden, route, navigation }) => {
  const styles = useStyles()
  const { colors, isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const focused = useIsFocused()
  const now = useNow(navigation)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [periodKey, setPeriodKey] = useState('ALL')
  // The accounts screen opens this one with { accountId, token }. A newer token wins over the
  // filter until the user changes it again, so no effect is needed to sync it.
  const params = (route && route.params) || {}
  const token = params.token || null
  const [accountPick, setAccountPick] = useState({ token: null, value: null })
  const account = accountPick.token === token && accountPick.token !== null
    ? accountPick.value
    : params.accountId || filters.account
  // A new token also picks the view: the list, unless the link asks for Insights (params.view).
  const [viewPick, setViewPick] = useState({ token: null, value: 'list' })
  const view = viewPick.token === token ? viewPick.value : params.view || 'list'
  const [limit, setLimit] = useState(PAGE)
  const [sheet, setSheet] = useState(null) // 'filters' | 'hidden'
  const [selected, setSelected] = useState(null)
  const [categorizing, setCategorizing] = useState(null)
  const { bumpPrefs } = useApp()
  const [requestDelete, undoBar] = useDeleteWithUndo()

  const setFilter = (patch) => { setFilters(f => ({ ...f, ...patch })); setLimit(PAGE) }
  const setAccount = (value) => { setAccountPick({ token, value }); setFilter({ account: value }) }
  const pickPeriod = (key) => { setPeriodKey(key); setFilter({ from: periodStart(key) }) }
  const clearAll = () => { setFilters(DEFAULT_FILTERS); setPeriodKey('ALL'); setAccountPick({ token, value: null }); setLimit(PAGE) }

  const effective = useMemo(() => ({ ...filters, account }), [filters, account])

  const allTags = useMemo(() => {
    const counts = new Map()
    for (const t of transactions) if (t.tags) for (const x of parseTags(t.tags)) counts.set(x, (counts.get(x) || 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([x]) => x)
  }, [transactions])

  const filtered = useMemo(() => filterTransactions(transactions, effective), [transactions, effective])
  const spentInView = useMemo(() => spentIn(filtered), [filtered])
  const accountChoices = useMemo(() => accountOptions(accounts, cards), [accounts, cards])
  const sections = useMemo(() => daySections(filtered, limit, now), [filtered, limit, now])
  const chips = activeFilterChips(effective, periodKey, accountChoices)

  const removeChip = (key) => {
    if (key === 'period') pickPeriod('ALL')
    else if (key === 'account') setAccount(null)
    else setFilter({ [key]: DEFAULT_FILTERS[key] })
  }

  const chooseCategory = async (cat, applyAll, sub) => {
    const tx = categorizing
    setCategorizing(null)
    if (applyAll) await createRule({ pattern: suggestPattern(tx) || tx.merchant, mapped_merchant: tx.merchant, category: cat, category_sub: sub })
    else await updateTransaction(tx, { category: cat, category_sub: subOf(cat, sub) })
    afterChange().catch(() => {})
    askRegularSalary(tx, cat, bumpPrefs)
  }

  const startCategorizing = (tx) => (isPassRow(tx) ? Alert.alert('Cannot change this', PASS_ROW_NOTE) : setCategorizing(tx))

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      {focused ? <StatusBar style={isDark ? 'light' : 'dark'} /> : null}
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">Activity</Text>
        <SegmentedControl
          accessibilityLabel="Activity view"
          options={[{ value: 'list', label: 'List' }, { value: 'insights', label: 'Insights' }]}
          value={view}
          onChange={(value) => setViewPick({ token, value })}
          style={styles.switch}
        />
      </View>

      {view === 'insights' ? <Insights transactions={transactions} now={now} chartsToken={chartsLinkToken(params, viewPick.token)} /> : (
        <>
          <View style={styles.searchRow}>
            <TextInput
              style={styles.search}
              placeholder="Search name, item, tag or amount"
              placeholderTextColor={colors.mute}
              accessibilityLabel="Search payments"
              value={filters.query}
              onChangeText={(v) => setFilter({ query: v })}
            />
            <TouchableOpacity
              style={[styles.filterButton, chips.length > 0 && styles.filterButtonOn]}
              onPress={() => setSheet('filters')}
              accessibilityRole="button"
              accessibilityLabel={chips.length ? `Filter payments, ${chips.length} active` : 'Filter payments'}
            >
              <Ionicons name="filter-outline" size={22} color={chips.length ? colors.onPrimary : colors.ink} />
            </TouchableOpacity>
          </View>
          {hasActiveFilters(effective) ? (
            <View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chipRow}>
                {chips.map(c => (
                  <TouchableOpacity key={c.key} style={styles.chip} onPress={() => removeChip(c.key)} accessibilityRole="button" accessibilityLabel={`Remove filter ${c.label}`}>
                    <Text style={styles.chipText}>{c.label}</Text>
                    <Ionicons name="close-outline" size={18} color={colors.ink} />
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={styles.clear} onPress={clearAll} accessibilityRole="button" accessibilityLabel="Clear all filters">
                  <Text style={styles.clearText}>Clear all</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          ) : null}

          <SectionList
            sections={sections}
            keyExtractor={item => item.id}
            renderItem={({ item }) => <Row item={item} stamp={`${item.updated_at}:${categoryLabel(item.category)}`}onOpen={setSelected} onCategory={startCategorizing} onDelete={requestDelete} />}
            renderSectionHeader={({ section }) => (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle} accessibilityRole="header">{section.title}</Text>
                <Text style={styles.sectionTotal}>{section.total > 0 ? `-${formatMoney(section.total)}` : ''}</Text>
              </View>
            )}
            ListHeaderComponent={
              <Text style={styles.summary}>
                {filtered.length} payment{filtered.length === 1 ? '' : 's'}{filtered.length ? `, spent ${formatMoney(Math.max(spentInView, 0))}` : ''}
              </Text>
            }
            stickySectionHeadersEnabled={false}
            onEndReached={() => filtered.length > limit && setLimit(limit + PAGE)}
            onEndReachedThreshold={0.5}
            initialNumToRender={15}
            windowSize={7}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={<EmptyState title="Nothing here" hint="Adjust the filters, or add a payment with the add button." />}
          />
        </>
      )}

      <FilterSheet
        visible={sheet === 'filters'}
        onClose={() => setSheet(null)}
        filters={effective}
        periodKey={periodKey}
        accounts={accountChoices}
        tags={allTags}
        resultCount={filtered.length}
        hiddenCount={hidden.length}
        onType={(v) => setFilter({ type: v })}
        onPeriod={pickPeriod}
        onCategory={(v) => setFilter({ category: v })}
        onAccount={setAccount}
        onTag={(v) => setFilter({ tag: v })}
        onShow={(v) => setFilter({ show: v })}
        onClear={clearAll}
        onShowHidden={() => setSheet('hidden')}
      />
      {sheet === 'hidden' ? <HiddenRepeatsSheet version={hidden.length} onClose={() => setSheet(null)} /> : null}

      {selected ? <TransactionDetail transaction={selected} onClose={() => setSelected(null)} onDelete={requestDelete} /> : null}
      <CategoryPicker visible={!!categorizing} onClose={() => setCategorizing(null)} onSelect={chooseCategory} tx={categorizing}
        current={categorizing && categorizing.category} currentSub={categorizing && categorizing.category_sub}
        merchant={categorizing && categorizing.merchant} />
      {undoBar}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.xl, marginBottom: spacing.md },
  title: { ...type.heading, color: colors.ink },
  switch: { flexGrow: 1, maxWidth: 240 },
  searchRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.xl },
  search: { ...type.bodyLarge, flex: 1, minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.soft, color: colors.ink, paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
  filterButton: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  filterButtonOn: { backgroundColor: colors.primary },
  chipRow: { gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.sm, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 48, paddingHorizontal: spacing.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.soft },
  chipText: { ...type.body, color: colors.ink },
  clear: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: spacing.sm },
  clearText: { ...type.bodyBold, color: colors.alert },
  listContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },
  summary: { ...type.caption, color: colors.mute, marginTop: spacing.md },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: spacing.md, paddingBottom: spacing.xs, gap: spacing.md },
  sectionTitle: { ...type.title, fontSize: type.bodyLarge.fontSize, color: colors.ink, flex: 1 },
  sectionTotal: { ...type.title, fontSize: type.bodyLarge.fontSize, color: colors.mute, fontVariant: ['tabular-nums'] },
  // Opaque, so the swipe actions do not show through.
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, backgroundColor: colors.bg, borderBottomWidth: 1, borderBottomColor: colors.line },
  circle: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1 },
  rowTitle: { ...type.bodyBold, color: colors.ink },
  rowSub: { ...type.caption, color: colors.mute, marginTop: 2 },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  notes: { ...type.caption, color: colors.ink, marginTop: 2 },
  amount: { ...type.bodyLargeBold, color: colors.ink, fontVariant: ['tabular-nums'] },
  incoming: { color: colors.good },
  dim: { color: colors.mute, fontFamily: type.body.fontFamily },
  action: { justifyContent: 'center', width: 110, gap: spacing.xs },
  actionPrimary: { backgroundColor: colors.primary },
  actionDanger: { backgroundColor: colors.alert },
  actionLeft: { alignItems: 'flex-start', paddingLeft: spacing.xl },
  actionRight: { alignItems: 'flex-end', paddingRight: spacing.xl },
  actionText: { ...type.bodyBold },
}))

export default withObservables([], () => ({
  transactions: observeLiveTransactions(),
  accounts: watch(col('accounts').query()),
  cards: watch(col('credit_cards').query()),
  hidden: watch(col('transactions').query(Q.where('dup_state', 'MERGED'))),
}))(Activity)
