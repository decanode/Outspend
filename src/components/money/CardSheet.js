import React, { useState } from 'react'
import { View, Text } from 'react-native'
import { Sheet, Field, Button } from '../ui'
import { useTheme } from '../../theme/ThemeContext'
import { dueAmount } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { formatDate, parseAmount, parseSignedAmount } from '../../utils/format'
import { Bar, useMoneyStyles, useToneColor } from './parts'

/** One credit card: what is owed, limit use, payments, view, edit. Mount only while open. */
export default function CardSheet({ row, activity, onClose, onSetDue, onEstimate, onPayment, onView, onEdit }) {
  const styles = useMoneyStyles()
  const tone = useToneColor()
  const { colors } = useTheme()
  const [dueInput, setDueInput] = useState('')
  const [paid, setPaid] = useState('')
  const [dueError, setDueError] = useState('')
  const [paidError, setPaidError] = useState('')
  const { card, due, spend, ratio, level } = row
  const shownDue = dueAmount(due.outstanding)
  const barColor = { ok: colors.primary, warning: colors.gold, critical: colors.alert }
  const words = { ok: '', warning: ' Close to the limit.', critical: ' Limit almost reached.' }

  const saveDue = () => {
    const value = parseSignedAmount(dueInput)
    if (!Number.isFinite(value)) return setDueError('Type what you owe now. Use 0 if nothing.')
    setDueError('')
    onSetDue(card, value)
  }
  const savePayment = () => {
    const value = parseAmount(paid)
    if (!value) return setPaidError('Enter an amount greater than 0.')
    setPaidError('')
    onPayment(card, value)
  }

  return (
    <Sheet visible onClose={onClose} title={card.last4 ? `${card.name} ending ${card.last4}` : card.name}>
      <Text style={[styles.big, { color: tone(shownDue.tone) }]}>{shownDue.text}</Text>
      <Text style={styles.text}>
        {due.estimated
          ? 'This is an estimate from your messages. It can be too high if a bill payment was never reported. Enter what you owe to fix it.'
          : `Counted from the ${formatMoney(due.openingDue)} you entered on ${formatDate(due.openingAt)}.${due.outstanding < 0 ? ' You have paid ahead.' : ''}`}
      </Text>

      {activity && activity.byId[card.id] ? <Text style={styles.note}>{activity.byId[card.id].line}</Text> : null}

      {card.limit > 0 ? (
        <View style={styles.block}>
          <Text style={styles.text}>{formatMoney(spend)} of {formatMoney(card.limit)} used this cycle.{words[level]}</Text>
          <Bar ratio={ratio} color={barColor[level]} />
          <Text style={styles.note}>You get an alert at 80% and 95% of the limit.</Text>
        </View>
      ) : (
        <View style={styles.block}>
          <Text style={styles.text}>{formatMoney(spend)} spent on this card this cycle. Add its limit to see how much is used.</Text>
        </View>
      )}

      <Field label="What you owe now" keyboardType="decimal-pad" value={dueInput} onChangeText={setDueInput} style={styles.block} />
      {dueError ? <Text style={[styles.text, { color: colors.alert }]} accessibilityLiveRegion="polite">{dueError}</Text> : null}
      <Button title="Set amount owed" onPress={saveDue} style={styles.gap} />
      {!due.estimated ? <Button title="Go back to the estimate" variant="ghost" onPress={() => onEstimate(card)} style={styles.gap} /> : null}

      <Field label="Bill payment the app missed" keyboardType="decimal-pad" value={paid} onChangeText={setPaid} style={styles.block} />
      {paidError ? <Text style={[styles.text, { color: colors.alert }]} accessibilityLiveRegion="polite">{paidError}</Text> : null}
      <Button title="Record payment" onPress={savePayment} style={styles.gap} />

      <Button title="View transactions" onPress={() => onView(card.id)} style={styles.block} />
      <Button title="Edit or delete" onPress={() => onEdit(card.id)} style={styles.gap} />
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
