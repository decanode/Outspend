// The tappable rows of the payment screen and the bar that offers Undo and "use for all".
import React from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../../theme/ThemeContext'

/** One fact with its current value; tapping opens its editor. An empty value shows `empty` as a call to add it. */
export const PaymentRow = ({ icon, label, value, empty = 'Add', onPress }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const shown = value || empty
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}. Change`}>
      <View style={styles.icon}><Ionicons name={icon} size={18} color={colors.primary} /></View>
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        <Text style={[styles.value, !value && styles.add]}>{shown}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.mute} />
    </TouchableOpacity>
  )
}

const BarButton = ({ title, onPress, accessibilityLabel }) => {
  const styles = useStyles()
  return (
    <TouchableOpacity style={styles.barButton} onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel || title}>
      <Text style={styles.barButtonText}>{title}</Text>
    </TouchableOpacity>
  )
}

/**
 * What was just saved. It stays until closed or the next change, so nobody has to hurry.
 * onUndo and onUseForAll are left out when they do not apply.
 */
export const SavedBar = ({ message, onUndo, onUseForAll, useForAllLabel, onDismiss }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={styles.bar}>
      <View style={styles.barTop}>
        <Text style={styles.barText} accessibilityLiveRegion="polite">{message}</Text>
        <TouchableOpacity style={styles.barClose} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Hide this message">
          <Ionicons name="close" size={20} color={colors.ink} />
        </TouchableOpacity>
      </View>
      {onUndo || onUseForAll ? (
        <View style={styles.barActions}>
          {onUseForAll ? <BarButton title="Yes, use for all" accessibilityLabel={useForAllLabel} onPress={onUseForAll} /> : null}
          {onUndo ? <BarButton title="Undo" onPress={onUndo} /> : null}
        </View>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  row: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.line,
  },
  icon: { width: 36, height: 36, borderRadius: radius.xl, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  // Wraps under the label when the text is large or the value long.
  texts: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.md },
  label: { ...type.body, color: colors.mute },
  value: { ...type.bodyBold, color: colors.ink, flexGrow: 1, flexShrink: 1, textAlign: 'right' },
  add: { color: colors.primary },
  bar: {
    marginHorizontal: spacing.lg, padding: spacing.sm, paddingLeft: spacing.lg, borderRadius: radius.lg,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, elevation: 6,
  },
  barTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  barText: { ...type.body, color: colors.ink, flex: 1 },
  barClose: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  barActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  barButton: { minHeight: 48, minWidth: 64, paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  barButtonText: { ...type.bodyBold, color: colors.primary },
}))
