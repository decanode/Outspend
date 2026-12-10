import React, { useMemo } from 'react'
import { FlatList, Text, View, StyleSheet } from 'react-native'
import PageModal from '../PageModal'
import { makeStyles } from '../../theme/ThemeContext'
import { formatMoney, spendEntries, incomeEntries } from '../../services/Analytics'
import { formatDate } from '../../utils/format'

/**
 * Every item behind one Insights category row, newest first. It uses the same spend/income entries
 * as the totals, so the list always adds up to the amount shown on the row.
 */
export default function CategoryItems({ title, name, income, txs, period, onClose }) {
  const styles = useStyles()
  const items = useMemo(() => {
    const entries = income ? incomeEntries(txs, period.start, period.end) : spendEntries(txs, period.start, period.end)
    return entries.filter(e => e.category === name).sort((a, b) => b.t.timestamp - a.t.timestamp)
  }, [txs, period, name, income])
  const total = items.reduce((sum, e) => sum + e.amount, 0)

  return (
    <PageModal title={title} onClose={onClose}>
      <Text style={styles.total}>{items.length} item{items.length === 1 ? '' : 's'}, {formatMoney(total)}</Text>
      <FlatList
        data={items}
        keyExtractor={(e) => e.t.id}
        showsVerticalScrollIndicator={false}
        renderItem={({ item: e }) => (
          <View style={styles.row} accessible>
            <View style={styles.main}>
              <Text style={styles.merchant} numberOfLines={1}>{e.merchant}</Text>
              <Text style={styles.date}>{formatDate(e.t.timestamp)}</Text>
            </View>
            <Text style={styles.amount}>{formatMoney(e.amount)}</Text>
          </View>
        )}
      />
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  total: { ...type.bodyBold, color: colors.mute, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  main: { flex: 1 },
  merchant: { ...type.bodyBold, color: colors.ink },
  date: { ...type.caption, color: colors.mute },
  amount: { ...type.bodyBold, color: colors.ink, fontVariant: ['tabular-nums'] },
}))
