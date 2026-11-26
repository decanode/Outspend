import React, { useState } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Sheet, Button, Chip } from '../ui'
import { useTheme } from '../../theme/ThemeContext'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'
import { TextButton, useMoneyStyles } from './parts'

const label = (tx) => `${formatMoney(tx.amount, tx.currency)} on ${formatDate(tx.timestamp)}`

/** Old ATM rows still counted as spending: choose which become cash moves; undo the ones applied. */
export function AtmHistorySheet({ candidates, applied, onApply, onUndo, onClose }) {
  const styles = useMoneyStyles()
  const { colors } = useTheme()
  const [skipped, setSkipped] = useState(() => new Set())
  const chosen = candidates.filter(c => !c.blocked && !skipped.has(c.tx.id)).map(c => c.tx.id)
  const toggle = (id) => setSkipped(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })

  return (
    <Sheet visible onClose={onClose} title="Old cash withdrawals">
      {candidates.length ? (
        <>
          <Text style={styles.text}>These look like cash taken out, but count as spending. As cash moves they stop counting as spending.</Text>
          {candidates.map(({ tx, blocked, addsToPocket }) => {
            const on = !blocked && !skipped.has(tx.id)
            return (
              <TouchableOpacity key={tx.id} disabled={!!blocked} onPress={() => toggle(tx.id)} accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: !!blocked }} style={[styles.rowBetween, styles.divider, { minHeight: 56 }]}>
                <Ionicons name={on ? 'checkbox-outline' : 'square-outline'} size={24} color={blocked ? colors.mute : colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.strong}>{label(tx)}</Text>
                  <Text style={styles.note}>
                    {blocked ? 'Split with others, so it stays as spending' : addsToPocket ? `${tx.merchant}. Also adds to your cash pocket` : tx.merchant}
                  </Text>
                </View>
              </TouchableOpacity>
            )
          })}
          <Button title={`Treat ${chosen.length} as cash moves`} disabled={!chosen.length} onPress={() => onApply(chosen)} style={styles.block} />
        </>
      ) : <Text style={styles.text}>Nothing left to review.</Text>}

      {applied.length ? (
        <View style={styles.block}>
          <Text style={styles.strong}>Already changed to cash moves</Text>
          {applied.map(tx => (
            <View key={tx.id} style={[styles.rowBetween, styles.divider]}>
              <Text style={[styles.text, { flex: 1 }]}>{label(tx)}</Text>
              <TextButton title="Undo" accessibilityLabel={`Undo cash move, ${label(tx)}`} onPress={() => onUndo([tx.id])} />
            </View>
          ))}
          <Button title="Undo all" variant="ghost" onPress={() => onUndo(null)} style={styles.gap} />
        </View>
      ) : null}
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}

/** Withdrawals whose bank account is unknown. */
export function UnmatchedSheet({ items, banks, onAssign, onClose }) {
  const styles = useMoneyStyles()
  return (
    <Sheet visible onClose={onClose} title="Which account was this cash from?">
      <Text style={styles.text}>Until you choose, this cash is left out of your total so it is not counted twice.</Text>
      {items.map(tx => (
        <View key={tx.id} style={styles.block}>
          <Text style={styles.strong}>{label(tx)}</Text>
          <View style={styles.wrap}>
            {banks.map(a => <Chip key={a.id} label={a.name} onPress={() => onAssign(tx, a)} />)}
          </View>
        </View>
      ))}
      {!items.length ? <Text style={styles.text}>All sorted.</Text> : null}
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
