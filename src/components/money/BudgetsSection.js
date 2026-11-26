import React, { useState } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { useTheme } from '../../theme/ThemeContext'
import { preview } from '../../services/MoneyView'
import { Section, SeeAll, Bar, useMoneyStyles } from './parts'

export default function BudgetsSection({ view, onEdit }) {
  const styles = useMoneyStyles()
  const { colors } = useTheme()
  const [expanded, setExpanded] = useState(false)
  if (!view.rows.length) return null
  const { shown, more } = preview(view.rows, expanded)
  const barColor = { ok: colors.primary, warning: colors.gold, over: colors.alert }

  return (
    <Section title={view.title}>
      {shown.map(b => (
        <TouchableOpacity key={b.id} onPress={() => onEdit(b.id)} accessibilityRole="button"
          accessibilityLabel={`${b.title}, ${b.left}. ${b.detail}. ${b.allowance || ''} Edit budget`} style={styles.block}>
          <View style={styles.rowBetween}>
            <Text style={[styles.text, { flex: 1 }]}>{b.title}</Text>
            <Text style={[styles.strong, b.level === 'over' && { color: colors.alert }]}>{b.left}</Text>
          </View>
          <Bar ratio={b.ratio} color={barColor[b.level]} />
          <Text style={styles.note}>{b.detail}</Text>
          {b.allowance ? <Text style={styles.note}>{b.allowance}</Text> : null}
        </TouchableOpacity>
      ))}
      {more ? <SeeAll expanded={expanded} count={view.rows.length} what="budgets" onPress={() => setExpanded(!expanded)} /> : null}
    </Section>
  )
}
