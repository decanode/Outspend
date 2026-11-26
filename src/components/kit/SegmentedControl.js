import React from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { makeStyles } from '../../theme/ThemeContext'

/** Single choice among a few options. options: [{ value, label }] */
export default function SegmentedControl({ options, value, onChange, accessibilityLabel, style }) {
  const styles = useStyles()
  return (
    <View style={[styles.track, style]} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {options.map(o => {
        const selected = o.value === value
        return (
          <TouchableOpacity
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={[styles.segment, selected && styles.selected]}
          >
            <Text style={[styles.label, selected && styles.labelSelected]}>{o.label}</Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  track: { flexDirection: 'row', backgroundColor: colors.soft, borderRadius: radius.lg, padding: spacing.xs, gap: spacing.xs },
  segment: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  selected: { backgroundColor: colors.primary },
  label: { ...type.body, color: colors.ink, textAlign: 'center' },
  labelSelected: { fontFamily: type.bodyBold.fontFamily, color: colors.onPrimary },
}))
