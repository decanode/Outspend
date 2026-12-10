import React from 'react'
import { Text } from 'react-native'
import { Button } from '../ui'
import { ListRow } from '../kit'
import { assetTypeLabel, currentValue } from '../../services/Assets'
import { formatMoney } from '../../regions'
import { Section, useMoneyStyles } from './parts'

const ICONS = {
  fd_rd: 'lock-closed-outline', mutual_funds: 'trending-up-outline', stocks: 'stats-chart-outline', gold: 'diamond-outline',
  ppf_epf_nps: 'shield-checkmark-outline', real_estate: 'home-outline', vehicle: 'car-outline',
}

const ordinal = (n) => {
  const t = n % 100
  if (t >= 11 && t <= 13) return `${n}th`
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`
}

/** Things the user owns that are not in a bank account (a deposit, gold, a home...). They count towards net worth. */
export default function AssetsSection({ assets, onOpen, onAdd }) {
  const styles = useMoneyStyles()
  return (
    <Section title="Things you own">
      {assets.length ? assets.map(a => {
        const now = currentValue(a)
        const plan = a.monthly_amount > 0 ? `${formatMoney(a.monthly_amount)} added on the ${ordinal(a.day_of_month)}${now.estimated ? ', estimated' : ''}` : null
        const subtitle = plan ? `${assetTypeLabel(a.type)}. ${plan}` : assetTypeLabel(a.type)
        return (
          <ListRow key={a.id} icon={ICONS[a.type] || 'cube-outline'} title={a.label} subtitle={subtitle}
            trailing={formatMoney(now.value)} accessibilityLabel={`${a.label}, worth ${formatMoney(now.value)}. ${plan ? plan + '. ' : ''}Change it.`} onPress={() => onOpen(a.id)} />
        )
      }) : <Text style={styles.note}>Deposits, funds, gold, a home or a vehicle. Add what they are worth now and change it whenever it moves.</Text>}
      <Button title="Add something you own" variant={assets.length ? 'ghost' : 'primary'} onPress={onAdd} style={styles.gap} />
    </Section>
  )
}
