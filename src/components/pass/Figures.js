import React from 'react'
import { View, Text } from 'react-native'
import { figures } from '../../services/PassView'
import usePassStyles from './styles'

/** "They owe you", "You owe" and "Held for lender", one per line so large text still fits. */
export default function Figures({ summary }) {
  const styles = usePassStyles()
  return (
    <View>
      {figures(summary).map(f => (
        <View key={f.key} style={styles.row} accessible>
          <Text style={[styles.text, styles.grow]}>{f.label}</Text>
          <Text style={styles.amount}>{f.value}</Text>
        </View>
      ))}
    </View>
  )
}
