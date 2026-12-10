import React from 'react'
import { Text } from 'react-native'
import { Button } from '../ui'
import { ListRow } from '../kit'
import { assetTypeLabel } from '../../services/Assets'
import { formatMoney } from '../../regions'
import { Section, useMoneyStyles } from './parts'

const ICONS = {
  fd_rd: 'lock-closed-outline', mutual_funds: 'trending-up-outline', stocks: 'stats-chart-outline', gold: 'diamond-outline',
  ppf_epf_nps: 'shield-checkmark-outline', real_estate: 'home-outline', vehicle: 'car-outline',
}

/** Things the user owns that are not in a bank account (a deposit, gold, a home...). They count towards net worth. */
export default function AssetsSection({ assets, onOpen, onAdd }) {
  const styles = useMoneyStyles()
  return (
    <Section title="Things you own">
      {assets.length ? assets.map(a => (
        <ListRow key={a.id} icon={ICONS[a.type] || 'cube-outline'} title={a.label} subtitle={assetTypeLabel(a.type)}
          trailing={formatMoney(a.value)} accessibilityLabel={`${a.label}, worth ${formatMoney(a.value)}. Change it.`} onPress={() => onOpen(a.id)} />
      )) : <Text style={styles.note}>Deposits, funds, gold, a home or a vehicle. Add what they are worth now and change it whenever it moves.</Text>}
      <Button title="Add something you own" variant={assets.length ? 'ghost' : 'primary'} onPress={onAdd} style={styles.gap} />
    </Section>
  )
}
