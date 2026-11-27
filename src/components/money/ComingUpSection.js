import React, { useState } from 'react'
import { Text } from 'react-native'
import { ListRow } from '../kit'
import { preview } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'
import { Section, SeeAll, useMoneyStyles } from './parts'

/** Payday and bills in the next 30 days. Tracked items and new ones are in "Every month". */
export default function ComingUpSection({ payday, bills, onSubscription }) {
  const styles = useMoneyStyles()
  const [allBills, setAllBills] = useState(false)
  if (!payday && !bills.items.length) return null
  const billList = preview(bills.items, allBills)

  return (
    <Section title="Coming up">
      {payday ? <ListRow icon="calendar-outline" title={payday.title} subtitle={payday.detail} /> : null}
      {billList.shown.map(it => (
        <ListRow key={`${it.id}-${it.date}`} icon="repeat-outline" title={it.name} subtitle={formatDate(it.date)}
          trailing={formatMoney(it.amount)} onPress={() => onSubscription(it.id)} />
      ))}
      {billList.more ? <SeeAll expanded={allBills} count={bills.items.length} what="bills" onPress={() => setAllBills(!allBills)} /> : null}
      {bills.items.length ? (
        <Text style={styles.note}>
          {bills.dueThisWeek > 0 ? `${formatMoney(bills.dueThisWeek)} due this week. ` : ''}{formatMoney(bills.total)} in total over the next 30 days.
        </Text>
      ) : null}
    </Section>
  )
}
