import React from 'react'
import { Text } from 'react-native'
import { Sheet, Button } from '../ui'
import { ListRow } from '../kit'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'
import { useMoneyStyles } from './parts'

const stateText = (sub) => (sub.is_active ? `Renews ${formatDate(sub.next_billing_date)} (${sub.billing_cycle.toLowerCase()})` : 'Paused')

export function SubscriptionListSheet({ subs, onOpen, onClose }) {
  const styles = useMoneyStyles()
  return (
    <Sheet visible onClose={onClose} title="Subscriptions">
      {subs.map(s => (
        <ListRow key={s.id} title={s.name} subtitle={stateText(s)} trailing={formatMoney(s.amount)} onPress={() => onOpen(s.id)} />
      ))}
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}

export function SubscriptionSheet({ sub, onEdit, onToggle, onDelete, onClose }) {
  const styles = useMoneyStyles()
  return (
    <Sheet visible onClose={onClose} title={sub.name}>
      <Text style={styles.big}>{formatMoney(sub.amount)}</Text>
      <Text style={styles.text}>{stateText(sub)}</Text>
      <Button title="Edit" onPress={() => onEdit(sub.id)} style={styles.block} />
      <Button title={sub.is_active ? 'Pause' : 'Resume'} onPress={() => onToggle(sub)} style={styles.gap} />
      <Button title="Delete subscription" variant="danger" onPress={() => onDelete(sub)} style={styles.gap} />
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
