// The number pad for amounts. It types only what services/EntryInput accepts, so the region's
// decimal mark is always right.
import React from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'decimal', '0', 'back']
const keyLabel = (key) => (key === 'back' ? 'Delete last digit' : key === 'decimal' ? 'Decimal point' : key)

/** format: { decimal, decimals }. onPress(key): a key for EntryInput.pressKey. */
export default function Keypad({ format, onPress, style }) {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={[styles.keypad, style]}>
      {KEYS.map(key => {
        if (key === 'decimal' && format.decimals === 0) return <View key={key} style={styles.key} />
        const back = key === 'back'
        return (
          <TouchableOpacity key={key} style={styles.key} onPress={() => onPress(key)} onLongPress={back ? () => onPress('clear') : undefined}
            accessibilityRole="button" accessibilityLabel={keyLabel(key)} accessibilityHint={back ? 'Hold to clear the amount' : undefined}>
            {back
              ? <Ionicons name="backspace-outline" size={28} color={colors.ink} />
              : <Text style={styles.keyText}>{key === 'decimal' ? format.decimal : key}</Text>}
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(({ colors, radius, type }) => ({
  keypad: { flexDirection: 'row', flexWrap: 'wrap' },
  key: { width: '33.33%', minHeight: 56, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  keyText: { ...type.heading, color: colors.ink },
}))
