import React from 'react'
import { Text } from 'react-native'
import { Sheet, Button } from '../ui'
import { SegmentedControl } from '../kit'
import { GROUP_IDS, GROUP_CHOICES } from '../../services/RecurringView'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'
import { useMoneyStyles } from './parts'

export const GROUP_OPTIONS = GROUP_IDS.map(value => ({ value, label: GROUP_CHOICES[value] }))

const yearlyCost = (sub) => (sub.billing_cycle === 'YEARLY'
  ? `${formatMoney(Math.round(sub.amount / 12))} a month, ${formatMoney(sub.amount)} a year`
  : `${formatMoney(sub.amount)} a month, ${formatMoney(Math.round(sub.amount * 12))} a year`)

const stateText = (sub, again) => {
  if (sub.cancelled_at) {
    return `Cancelled ${formatDate(sub.cancelled_at)}. No reminder, nothing set aside.${again ? ` Charged again: ${again}.` : ''}`
  }
  if (!sub.is_active) return 'Paused. No reminder, and not counted.'
  const trial = sub.trial_end > Date.now() ? ` Free trial ends ${formatDate(sub.trial_end)}.` : ''
  return `Renews ${formatDate(sub.next_billing_date)}. Reminder 3 days before, if notifications are allowed.${trial}`
}

/** again: what a cancelled item charged since, as text, or null. */
export function SubscriptionSheet({ sub, group, again, onGroup, onEdit, onToggle, onCancel, onDelete, onClose }) {
  const styles = useMoneyStyles()
  const cancelled = !!sub.cancelled_at
  return (
    <Sheet visible onClose={onClose} title={sub.name}>
      <Text style={styles.big}>{formatMoney(sub.amount)}</Text>
      <Text style={styles.note}>{yearlyCost(sub)}</Text>
      <Text style={styles.text}>{stateText(sub, again)}</Text>
      {cancelled ? null : (
        <>
          <Text style={styles.note}>Listed under</Text>
          <SegmentedControl options={GROUP_OPTIONS} value={group} onChange={(value) => onGroup(sub.id, value)} />
          <Button title="Edit" onPress={() => onEdit(sub.id)} style={styles.block} />
        </>
      )}
      <Button title={sub.is_active ? 'Pause' : 'Resume'} onPress={() => onToggle(sub)} style={styles.gap} />
      {cancelled ? null : (
        <>
          <Button title="Mark cancelled" onPress={() => onCancel(sub)} style={styles.gap} />
          <Text style={styles.note}>This does not cancel it with the company.</Text>
        </>
      )}
      <Button title="Delete" variant="danger" onPress={() => onDelete(sub)} style={styles.gap} accessibilityLabel={`Delete ${sub.name}`} />
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
