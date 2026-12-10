import React from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { Button, Sheet } from '../ui'
import { makeStyles } from '../../theme/ThemeContext'

/** Offered when the period's budget is used up. Calm, never blocks the screen, and can be closed. */
export default function RescueSheet({ options, onPick, onClose, visible = true }) {
  const styles = useStyles()
  return (
    <Sheet visible={visible} onClose={onClose} title="This period's budget is used up">
      <Text style={styles.line}>Nothing is lost. Pick how to carry on, and change it any time.</Text>
      {(options || []).map(o => (
        <TouchableOpacity key={o.id} style={styles.row} onPress={() => onPick && onPick(o)} accessibilityRole="button"
          accessibilityLabel={`${o.title}. ${o.detail}`}>
          <View>
            <Text style={styles.title}>{o.title}</Text>
            <Text style={styles.detail}>{o.detail}</Text>
          </View>
        </TouchableOpacity>
      ))}
      <Button title="Close" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  line: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  row: { minHeight: 56, justifyContent: 'center', backgroundColor: colors.soft, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm },
  title: { ...type.bodyBold, color: colors.ink },
  detail: { ...type.body, color: colors.mute },
}))
