import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { makeStyles, useTheme } from '../../theme/ThemeContext'

/** Theme color for a view-model tone ('good' | 'alert' | 'mute' | 'ink'). */
export const useToneColor = () => {
  const { colors } = useTheme()
  return (tone) => colors[tone] || colors.ink
}

export const Section = ({ title, right, children }) => {
  const styles = useMoneyStyles()
  return (
    <View style={styles.section}>
      {title ? (
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
          {right ? <Text style={styles.sectionRight}>{right}</Text> : null}
        </View>
      ) : null}
      {children}
    </View>
  )
}

/** A text-only action with a full-size touch target. */
export const TextButton = ({ title, onPress, accessibilityLabel, color, style }) => {
  const styles = useMoneyStyles()
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={[styles.textButton, style]}>
      <Text style={[styles.textButtonLabel, color && { color }]}>{title}</Text>
    </TouchableOpacity>
  )
}

export const SeeAll = ({ expanded, count, what, onPress }) => (
  <TextButton title={expanded ? 'Show less' : `See all ${count}`} accessibilityLabel={expanded ? `Show fewer ${what}` : `See all ${count} ${what}`} onPress={onPress} />
)

/** Progress bar. Always pair it with words: the color alone says nothing. */
export const Bar = ({ ratio, color }) => {
  const styles = useMoneyStyles()
  const { colors } = useTheme()
  const width = Math.max(2, Math.min(100, Math.round(ratio * 100)))
  return (
    <View style={styles.track} importantForAccessibility="no-hide-descendants">
      <View style={[styles.fill, { width: `${width}%`, backgroundColor: color || colors.primary }]} />
    </View>
  )
}

export const useMoneyStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  section: { marginTop: spacing.xl },
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  sectionTitle: { ...type.title, color: colors.ink },
  sectionRight: { ...type.bodyBold, color: colors.mute },
  textButton: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: spacing.xs },
  textButtonLabel: { ...type.bodyBold, color: colors.primary },
  track: { height: 12, borderRadius: 6, backgroundColor: colors.soft, overflow: 'hidden', marginTop: spacing.xs },
  fill: { height: 12, borderRadius: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  box: { backgroundColor: colors.soft, borderRadius: radius.lg, padding: spacing.lg, marginTop: spacing.sm },
  text: { ...type.body, color: colors.ink },
  strong: { ...type.bodyBold, color: colors.ink },
  note: { ...type.caption, color: colors.mute, marginTop: spacing.xs },
  big: { ...type.heading, color: colors.ink, fontVariant: ['tabular-nums'] },
  amount: { ...type.bodyLargeBold, color: colors.ink, fontVariant: ['tabular-nums'], flexShrink: 1 },
  block: { marginTop: spacing.lg },
  gap: { marginTop: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
}))
