import React from 'react'
import { Sheet, Button } from '../ui'
import { ListRow } from '../kit'
import { useMoneyStyles } from './parts'

const OPTIONS = [
  ['account', 'wallet-outline', 'Account', 'Bank, wallet or cash'],
  ['card', 'card-outline', 'Credit card', 'Dues, limit use and alerts'],
  ['setup', 'sparkles-outline', 'Banks and cards from messages', 'Add what the app has seen, and link payments'],
  ['cash', 'cash-outline', 'Cash in hand', 'Count the cash you have now'],
  ['withdrawal', 'swap-horizontal-outline', 'ATM withdrawal', 'Move money into your cash pocket'],
  ['budget', 'pie-chart-outline', 'Budget', 'A monthly cap, overall or per category'],
  ['goal', 'flag-outline', 'Savings goal', 'See what to put aside each month'],
  ['subscription', 'repeat-outline', 'Subscription', 'Get a reminder before it renews'],
]

export default function AddMenu({ onPick, onClose }) {
  const styles = useMoneyStyles()
  return (
    <Sheet visible onClose={onClose} title="Add">
      {OPTIONS.map(([key, icon, title, subtitle]) => (
        <ListRow key={key} icon={icon} title={title} subtitle={subtitle} onPress={() => onPick(key)} />
      ))}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
