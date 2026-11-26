import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../../theme/ThemeContext'

/**
 * Flat list row: icon circle, title, subtitle, trailing. `icon` is an Ionicons name (use the
 * outline style). `trailing` is a string or any element. Pressable only when onPress is given.
 */
export default function ListRow({ icon, iconColor, title, subtitle, trailing, trailingColor, onPress, divider = true, accessibilityLabel, style }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const Container = onPress ? TouchableOpacity : View
  return (
    <Container
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[styles.row, divider && styles.divider, style]}
    >
      {icon ? (
        <View style={styles.circle}><Ionicons name={icon} size={20} color={iconColor || colors.primary} /></View>
      ) : null}
      <View style={styles.middle}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {typeof trailing === 'string'
        ? <Text style={[styles.trailing, trailingColor && { color: trailingColor }]}>{trailing}</Text>
        : trailing}
    </Container>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  circle: { width: 40, height: 40, borderRadius: radius.lg, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1 },
  title: { ...type.bodyBold, color: colors.ink },
  subtitle: { ...type.caption, color: colors.mute, marginTop: 2 },
  trailing: { ...type.bodyLargeBold, color: colors.ink, fontVariant: ['tabular-nums'] },
}))
