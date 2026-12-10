import React from 'react'
import { Sheet, Button } from '../ui'
import { ListRow } from '../kit'
import { useMoneyStyles } from './parts'

// What can be added depends on which page of Money is open, so the list stays short.
const WORTH = [
  ['account', 'business-outline', 'Savings or bank account', 'Type its balance. It counts towards your net worth'],
  ['cash', 'cash-outline', 'Cash in hand', 'Count the cash you have now'],
  ['asset', 'diamond-outline', 'Something I own', 'A deposit, funds, gold, a home or a vehicle'],
  ['loan', 'document-text-outline', 'A loan', 'Taken off your net worth'],
  ['card', 'card-outline', 'Credit card', 'Dues, limit use and alerts'],
  ['withdrawal', 'swap-horizontal-outline', 'ATM withdrawal', 'Move money into your cash pocket'],
  ['setup', 'sparkles-outline', 'Banks and cards from messages', 'Add what the app has seen, and link payments'],
]
const PLANS = [
  ['budget', 'pie-chart-outline', 'Budget', 'A monthly cap, overall or per category'],
  ['goal', 'flag-outline', 'Savings goal', 'See what to put aside each month'],
  ['subscription', 'repeat-outline', 'Subscription', 'Get a reminder before it renews'],
]

export default function AddMenu({ page = 'worth', onPick, onClose }) {
  const styles = useMoneyStyles()
  return (
    <Sheet visible onClose={onClose} title="Add">
      {(page === 'plans' ? PLANS : WORTH).map(([key, icon, title, subtitle]) => (
        <ListRow key={key} icon={icon} title={title} subtitle={subtitle} onPress={() => onPick(key)} />
      ))}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
