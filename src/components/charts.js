import React from 'react'
import { View, Text } from 'react-native'
import { makeStyles, useTheme } from '../theme/ThemeContext'

/** Labelled horizontal bar: ratio is 0..1 of the track. */
export const HBar = ({ label, value, ratio, color, right }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={styles.hbar}>
      <View style={styles.hbarHead}>
        <Text style={styles.hbarLabel} numberOfLines={1}>{label}</Text>
        <Text style={styles.hbarValue}>{value}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.max(2, Math.min(100, Math.round(ratio * 100)))}%`, backgroundColor: color || colors.good }]} />
      </View>
      {right ? <Text style={styles.hbarRight}>{right}</Text> : null}
    </View>
  )
}

/** Tiny bar sparkline built from Views (no chart library needed). */
export const MiniBars = ({ values, color, height = 28 }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const max = Math.max(...values, 1)
  return (
    <View style={[styles.mini, { height }]}>
      {values.map((v, i) => (
        <View key={i} style={[styles.miniBar, { height: Math.max(2, (v / max) * height), backgroundColor: color || colors.good, opacity: i === values.length - 1 ? 1 : 0.55 }]} />
      ))}
    </View>
  )
}

export const Pill = ({ text, color }) => {
  const styles = useStyles()
  return (
    <View style={styles.pill}>
      <Text style={[styles.pillText, { color }]}>{text}</Text>
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  hbar: { marginBottom: spacing.md },
  hbarHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.xs },
  hbarLabel: { ...type.body, color: colors.ink, flex: 1, marginRight: spacing.sm },
  hbarValue: { ...type.body, color: colors.mute, fontVariant: ['tabular-nums'] },
  hbarRight: { ...type.caption, color: colors.mute, marginTop: 2 },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  mini: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  miniBar: { width: 8, borderRadius: 2 },
  pill: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, alignSelf: 'flex-start', backgroundColor: colors.soft },
  pillText: { ...type.bodyBold, fontSize: type.caption.fontSize },
}))
