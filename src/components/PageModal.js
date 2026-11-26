import React from 'react'
import { View, Text, TouchableOpacity, Modal } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import useReduceMotion from './useReduceMotion'

/** Title row of a sub-page, with a back button. */
export const PageHeader = ({ title, onBack }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={styles.head}>
      {onBack ? (
        <TouchableOpacity style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </TouchableOpacity>
      ) : null}
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
    </View>
  )
}

/** A full-screen sub-page. Android Back and the back button both call onClose. */
export default function PageModal({ title, onClose, children }) {
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()
  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.screen, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
        <PageHeader title={title} onBack={onClose} />
        {children}
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 56, marginBottom: spacing.sm },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.md },
  title: { ...type.heading, color: colors.ink, flex: 1 },
}))
