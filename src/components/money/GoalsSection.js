import React, { useState } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { makeStyles, useTheme } from '../../theme/ThemeContext'
import { goalView, preview } from '../../services/MoneyView'
import { Section, SeeAll } from './parts'
import useEased from '../useEased'

const SIZE = 52
const R = 22
const LENGTH = 2 * Math.PI * R

const Ring = ({ pct, color }) => {
  const shown = useEased(pct)
  return (
    <View importantForAccessibility="no-hide-descendants">
      <Svg width={SIZE} height={SIZE}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={color} strokeOpacity={0.2} strokeWidth={7} />
        {shown > 0 ? (
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round"
            strokeDasharray={`${(LENGTH * shown) / 100} ${LENGTH}`} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
        ) : null}
      </Svg>
    </View>
  )
}

export default function GoalsSection({ goals, surplus, onEdit, onAddMoney }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [expanded, setExpanded] = useState(false)
  if (!goals.length) return null
  const { shown, more } = preview(goals, expanded)

  return (
    <Section title="Savings goals">
      {shown.map(g => {
        const v = goalView(g, surplus)
        return (
          <View key={g.id} style={styles.card}>
            <View style={styles.top}>
              <Ring pct={v.pct} color={colors.onGold} />
              <View style={styles.words}>
                <Text style={styles.title}>{v.title}</Text>
                <Text style={styles.text}>{v.saved}</Text>
              </View>
            </View>
            <Text style={styles.text}>{v.message}</Text>
            <View style={styles.actions}>
              {!v.done ? (
                <TouchableOpacity style={styles.button} onPress={() => onAddMoney(g.id)} accessibilityRole="button" accessibilityLabel={`Add or take out money, ${g.name}`}>
                  <Text style={styles.title}>Add money</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.button} onPress={() => onEdit(g.id)} accessibilityRole="button" accessibilityLabel={`Edit goal ${g.name}`}>
                <Text style={styles.title}>Edit</Text>
              </TouchableOpacity>
            </View>
          </View>
        )
      })}
      {more ? <SeeAll expanded={expanded} count={goals.length} what="goals" onPress={() => setExpanded(!expanded)} /> : null}
    </Section>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  card: { backgroundColor: colors.gold, borderRadius: radius.lg, padding: spacing.lg, marginTop: spacing.sm, gap: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  words: { flex: 1 },
  title: { ...type.bodyBold, color: colors.onGold },
  text: { ...type.body, color: colors.onGold },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.onGold },
}))
