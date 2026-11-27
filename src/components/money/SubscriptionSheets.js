import React from 'react'
import { Text } from 'react-native'
import { Sheet, Button } from '../ui'
import { SegmentedControl } from '../kit'
import { GROUP_IDS, GROUP_CHOICES } from '../../services/RecurringView'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'
import { useMoneyStyles } from './parts'

export const GROUP_OPTIONS = GROUP_IDS.map(value => ({ value, label: GROUP_CHOICES[value] }))

const stateText = (sub) => (sub.is_active
  ? `Renews ${formatDate(sub.next_billing_date)} (${sub.billing_cycle.toLowerCase()}). You get a reminder 3 days before, if notifications are allowed.`
  : 'Paused. No reminder, and not counted.')

export function SubscriptionSheet({ sub, group, onGroup, onEdit, onToggle, onDelete, onClose }) {
  const styles = useMoneyStyles()
  return (
    <Sheet visible onClose={onClose} title={sub.name}>
      <Text style={styles.big}>{formatMoney(sub.amount)}</Text>
      <Text style={styles.text}>{stateText(sub)}</Text>
      <Text style={styles.note}>Listed under</Text>
      <SegmentedControl options={GROUP_OPTIONS} value={group} onChange={(value) => onGroup(sub.id, value)} />
      <Button title="Edit" onPress={() => onEdit(sub.id)} style={styles.block} />
      <Button title={sub.is_active ? 'Pause' : 'Resume'} onPress={() => onToggle(sub)} style={styles.gap} />
      <Button title="Delete" variant="danger" onPress={() => onDelete(sub)} style={styles.gap} accessibilityLabel={`Delete ${sub.name}`} />
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
