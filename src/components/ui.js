import React, { useEffect, useState } from 'react'
import {
  View, Text, TextInput, TouchableOpacity, Modal, StyleSheet, Pressable, ScrollView,
  KeyboardAvoidingView, Platform, Animated,
} from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import { palettes, type, spacing, radius } from '../theme/tokens'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import useReduceMotion from './useReduceMotion'

export const Button = ({ title, onPress, variant = 'primary', disabled, style, accessibilityLabel }) => {
  const styles = useStyles()
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={[styles.button, variant === 'primary' && styles.buttonPrimary, variant === 'ghost' && styles.buttonGhost, disabled && { opacity: 0.4 }, style]}
    >
      <Text style={[styles.buttonText, variant === 'primary' && styles.buttonTextPrimary, variant === 'danger' && styles.buttonTextDanger, variant === 'ghost' && styles.buttonTextGhost]}>{title}</Text>
    </TouchableOpacity>
  )
}

export const Chip = ({ label, selected, onPress, color }) => {
  const styles = useStyles()
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      // A custom color (a category) tints the chip and keeps the normal text color, so any hue stays readable.
      style={[styles.chip, selected && (color ? { backgroundColor: color + '33', borderColor: color } : styles.chipSelected)]}
    >
      <Text style={[styles.chipText, selected && !color && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  )
}

/**
 * A single-choice control that looks like a field. Tapping opens a sheet with the options.
 * options: [{ value, label }]
 */
export const Dropdown = ({ label, value, options, onChange, style }) => {
  const [open, setOpen] = useState(false)
  const styles = useStyles()
  const { colors } = useTheme()
  const current = options.find(o => o.value === value)
  const active = value !== options[0].value // first option is always the "no filter" choice
  return (
    <View style={[{ flexBasis: '48%', flexGrow: 1 }, style]}>
      <TouchableOpacity accessibilityRole="button" style={[styles.dropdown, active && { borderColor: colors.primary }]} onPress={() => setOpen(true)}>
        <Text style={styles.dropdownLabel}>{label}</Text>
        <View style={styles.dropdownRow}>
          <Text style={[styles.dropdownValue, active && { color: colors.primary }]} numberOfLines={1}>{current ? current.label : '—'}</Text>
          <Ionicons name="chevron-down" size={14} color={active ? colors.primary : colors.mute} />
        </View>
      </TouchableOpacity>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        {options.map(o => (
          <TouchableOpacity key={String(o.value)} accessibilityRole="button" accessibilityState={{ selected: o.value === value }}
            style={styles.option} onPress={() => { setOpen(false); onChange(o.value) }}>
            <Text style={[styles.optionText, o.value === value && styles.optionTextSelected]}>{o.label}</Text>
            {o.value === value ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
          </TouchableOpacity>
        ))}
      </Sheet>
    </View>
  )
}

/**
 * Date field with the system calendar. value/onChange use 'YYYY-MM-DD' strings so forms keep
 * their existing parsing. Dates are built in local time (no UTC shifting).
 */
export const DateField = ({ label, value, onChange, minimumDate, maximumDate, style, placeholder }) => {
  const styles = useStyles()
  const { colors, scheme } = useTheme()
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  const current = parts ? new Date(+parts[1], +parts[2] - 1, +parts[3]) : new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const fmt = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  if (Platform.OS === 'ios') {
    // The compact picker always shows a date, so an unset one gets its own button first.
    if (!parts && placeholder) {
      return (
        <View style={style}>
          {label ? <Text style={styles.label}>{label}</Text> : null}
          <TouchableOpacity accessibilityRole="button" style={[styles.input, styles.dateRow]} onPress={() => onChange(fmt(current))}>
            <Text style={styles.dateText}>{placeholder}</Text>
            <Ionicons name="calendar-outline" size={20} color={colors.mute} />
          </TouchableOpacity>
        </View>
      )
    }
    return (
      <View style={style}>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        <DateTimePicker
          value={current}
          mode="date"
          display="compact"
          themeVariant={scheme}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={(_event, date) => { if (date) onChange(fmt(date)) }}
          style={{ alignSelf: 'flex-start' }}
        />
      </View>
    )
  }
  const open = () => DateTimePickerAndroid.open({
    value: current,
    mode: 'date',
    minimumDate,
    maximumDate,
    onChange: (event, date) => {
      if (event.type === 'set' && date) onChange(fmt(date))
    },
  })
  return (
    <View style={style}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TouchableOpacity accessibilityRole="button" style={[styles.input, styles.dateRow]} onPress={open}>
        <Text style={styles.dateText}>{!parts && placeholder ? placeholder : current.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
        <Ionicons name="calendar-outline" size={20} color={colors.mute} />
      </TouchableOpacity>
    </View>
  )
}

export const Field = ({ label, style, ...props }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={style}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput style={styles.input} placeholderTextColor={colors.mute} accessibilityLabel={label} {...props} />
    </View>
  )
}

export const EmptyState = ({ icon, title, hint }) => {
  const styles = useStyles()
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {hint ? <Text style={styles.emptyHint}>{hint}</Text> : null}
    </View>
  )
}

export const SectionTitle = ({ children, right }) => {
  const styles = useStyles()
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{children}</Text>
      {right}
    </View>
  )
}

/** Bottom sheet built on Modal: tap the backdrop or hardware back to dismiss. */
export const Sheet = ({ visible, onClose, title, children }) => {
  const styles = useStyles()
  const reduceMotion = useReduceMotion()
  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      {/* Android needs this too: a Modal drawn edge to edge is not resized for the keyboard. 'padding' only adds
          the height the keyboard really covers, so a window that does resize is not lifted twice. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={styles.sheet}>
          {title ? <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text> : null}
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

/** Transient message with an optional action (e.g. Undo). */
export const Snackbar = ({ message, actionLabel, onAction, onDismiss, duration = 5000 }) => {
  const styles = useStyles()
  const [opacity] = useState(() => new Animated.Value(0))
  const reduceMotion = useReduceMotion()
  // Each new message fades and rises into place. Separate from the timer, so a re-render cannot replay it.
  useEffect(() => {
    if (!message) return
    if (reduceMotion) {
      opacity.setValue(1)
      return
    }
    opacity.setValue(0)
    Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start()
  }, [message, reduceMotion, opacity])
  useEffect(() => {
    if (!message) return undefined
    const t = setTimeout(onDismiss, duration)
    return () => clearTimeout(t)
  }, [message, duration, onDismiss])
  if (!message) return null
  const rise = opacity.interpolate({ inputRange: [0, 1], outputRange: [spacing.md, 0] })
  return (
    <Animated.View style={[styles.snackbar, { opacity, transform: [{ translateY: rise }] }]} accessibilityLiveRegion="polite">
      <Text style={styles.snackText}>{message}</Text>
      {actionLabel ? (
        <TouchableOpacity accessibilityRole="button" style={styles.snackButton} onPress={onAction}>
          <Text style={styles.snackAction}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  )
}

const screenSheet = ({ colors }) => ({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg },
  header: { ...type.heading, color: colors.ink, marginTop: 40, marginBottom: spacing.lg },
  amount: { ...type.bodyLargeBold, fontVariant: ['tabular-nums'] },
  rowTitle: { ...type.bodyLarge, color: colors.ink },
  rowSub: { ...type.caption, color: colors.mute, marginTop: spacing.xs },
  // Indigo in both themes: the one legacy button using it draws a white icon.
  fab: {
    position: 'absolute', right: spacing.xxl, backgroundColor: palettes.light.primary, width: 56, height: 56, borderRadius: radius.lg,
    alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 2 }, shadowRadius: 4,
  },
})

/** Themed screen styles for migrated screens. */
export const useScreenStyles = makeStyles(screenSheet)

/** TRANSITION ONLY: static dark copy for screens not yet migrated. */
export const screenStyles = StyleSheet.create(screenSheet({ colors: palettes.dark }))

const useStyles = makeStyles(({ colors }) => ({
  button: { minHeight: 48, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonGhost: { backgroundColor: 'transparent' },
  buttonText: { ...type.bodyLargeBold, color: colors.ink, textAlign: 'center' },
  buttonTextPrimary: { color: colors.onPrimary },
  buttonTextDanger: { color: colors.alert },
  buttonTextGhost: { color: colors.mute },
  chip: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.xl,
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.soft, marginRight: spacing.sm, marginBottom: spacing.sm,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...type.body, color: colors.ink },
  chipTextSelected: { fontFamily: type.bodyBold.fontFamily, color: colors.onPrimary },
  label: { ...type.caption, color: colors.mute, marginBottom: spacing.xs },
  dateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateText: { ...type.bodyLarge, color: colors.ink },
  dropdown: {
    minHeight: 48, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.soft, borderRadius: radius.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.sm, marginRight: spacing.sm,
  },
  dropdownLabel: { ...type.caption, color: colors.mute },
  dropdownRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dropdownValue: { ...type.body, color: colors.ink, flexShrink: 1 },
  option: {
    minHeight: 48, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line,
  },
  optionText: { ...type.bodyLarge, color: colors.ink, flex: 1 },
  optionTextSelected: { fontFamily: type.bodyLargeBold.fontFamily, color: colors.primary },
  input: {
    ...type.bodyLarge, minHeight: 48, backgroundColor: colors.soft, borderRadius: radius.sm, padding: spacing.md, color: colors.ink,
    borderWidth: 1, borderColor: colors.line,
  },
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: spacing.xxl },
  emptyTitle: { ...type.bodyLargeBold, color: colors.ink, textAlign: 'center' },
  emptyHint: { ...type.body, color: colors.mute, textAlign: 'center', marginTop: spacing.sm },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  sectionTitle: { ...type.title, color: colors.ink },
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.xl,
    maxHeight: '85%', flexShrink: 1, borderColor: colors.line, borderWidth: 1,
  },
  sheetTitle: { ...type.title, color: colors.ink, marginBottom: spacing.lg },
  snackbar: {
    position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.xxl, minHeight: 56,
    backgroundColor: colors.surface, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.xs,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', elevation: 6,
  },
  snackText: { ...type.body, color: colors.ink, flex: 1 },
  snackButton: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', marginLeft: spacing.lg },
  snackAction: { ...type.bodyBold, color: colors.primary },
}))
