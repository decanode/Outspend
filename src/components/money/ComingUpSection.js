import React, { useState } from 'react'
import { View, Text } from 'react-native'
import { Button } from '../ui'
import { ListRow } from '../kit'
import { useTheme } from '../../theme/ThemeContext'
import { preview } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'
import { Section, SeeAll, useMoneyStyles } from './parts'

/** Payday, bills in the next 30 days, tracked subscriptions and charges that look recurring. */
export default function ComingUpSection({ payday, bills, subs, suggestions, onSubscription, onAllSubscriptions, onTrack, onDismiss }) {
  const styles = useMoneyStyles()
  const [allBills, setAllBills] = useState(false)
  const [allSuggestions, setAllSuggestions] = useState(false)
  if (!payday && !subs.length && !suggestions.length) return null
  const billList = preview(bills.items, allBills)
  const suggestionList = preview(suggestions, allSuggestions)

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
      ) : subs.length ? <Text style={styles.note}>No bills due in the next 30 days.</Text> : null}
      {subs.length ? <ListRow icon="list-outline" title="All subscriptions" subtitle={`${subs.length} tracked, including paused`} onPress={onAllSubscriptions} /> : null}

      {suggestionList.shown.map(s => (
        <View key={s.key} style={styles.box}>
          <Text style={styles.strong}>{s.merchant}, {formatMoney(s.amount)} {s.cycle.toLowerCase()}</Text>
          <Text style={styles.note}>Looks like a recurring charge. Track it and get a reminder before it renews?</Text>
          <View style={styles.wrap}>
            <SuggestionButton title="Track" variant="primary" onPress={() => onTrack(s)} />
            <SuggestionButton title="Dismiss" variant="ghost" onPress={() => onDismiss(s)} />
          </View>
        </View>
      ))}
      {suggestionList.more ? <SeeAll expanded={allSuggestions} count={suggestions.length} what="suggested subscriptions" onPress={() => setAllSuggestions(!allSuggestions)} /> : null}
    </Section>
  )
}

const SuggestionButton = (props) => {
  const { spacing } = useTheme()
  return <Button {...props} style={{ marginRight: spacing.sm }} />
}
