import React, { useState } from 'react'
import { View, Text } from 'react-native'
import { preview } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { useTheme } from '../../theme/ThemeContext'
import { Section, SeeAll, TextButton, useMoneyStyles } from './parts'

export default function OwedSection({ owed, onSettle }) {
  const styles = useMoneyStyles()
  const { colors, spacing } = useTheme()
  const [expanded, setExpanded] = useState(false)
  if (!owed.people.length) return null
  const { shown, more } = preview(owed.people, expanded)

  return (
    <Section title="Owed to you" right={owed.homeTotal > 0 ? formatMoney(owed.homeTotal) : null}>
      {shown.map(p => (
        <View key={p.person} style={[styles.rowBetween, styles.divider, { paddingVertical: spacing.sm }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.strong}>{p.person}</Text>
            <Text style={styles.note}>{p.countText}</Text>
          </View>
          <Text style={[styles.amount, { color: colors.good }]}>{p.amountText}</Text>
          <TextButton title="Settle" accessibilityLabel={`Settle with ${p.person}`} onPress={() => onSettle(p)} />
        </View>
      ))}
      {more ? <SeeAll expanded={expanded} count={owed.people.length} what="people who owe you" onPress={() => setExpanded(!expanded)} /> : null}
    </Section>
  )
}
