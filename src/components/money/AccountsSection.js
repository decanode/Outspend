import React from 'react'
import { View, Text } from 'react-native'
import { ListRow } from '../kit'
import { dueAmount, signedMoney } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { Section, useMoneyStyles, useToneColor } from './parts'

const ICONS = { SAVINGS: 'business-outline', WALLET: 'wallet-outline', CASH: 'cash-outline' }

/** Account, cash pocket and card rows, then anything about them that needs a decision. */
export default function AccountsSection({ summary, atm, onAccount, onCard, onUnmatched, onAtmHistory }) {
  const styles = useMoneyStyles()
  const tone = useToneColor()
  const { accountRows, cardRows, unmatched, unmatchedCash } = summary
  const toReview = atm.candidates.filter(c => !c.blocked).length
  const anyHistory = atm.candidates.length > 0 || atm.applied.length > 0
  if (!accountRows.length && !cardRows.length && !anyHistory) return null

  const status = (s) => <Text style={{ color: tone(s.tone) }}>{s.text}</Text>

  return (
    <Section>
      {accountRows.map(r => (
        <ListRow key={r.id} icon={ICONS[r.account.type] || 'wallet-outline'} title={r.account.name} subtitle={status(r.status)}
          trailing={signedMoney(r.balance)} onPress={() => onAccount(r.id)} />
      ))}
      {cardRows.map(r => {
        const due = dueAmount(r.due.outstanding)
        return (
          <ListRow key={r.id} icon="card-outline" title={r.card.name} subtitle={status(r.status)}
            trailing={due.text} trailingColor={tone(due.tone)} onPress={() => onCard(r.id)} />
        )
      })}
      {unmatched.length > 0 ? (
        <View style={styles.box}>
          <ListRow icon="alert-circle-outline" divider={false} onPress={onUnmatched}
            title={`Which account was this cash from? (${unmatched.length})`}
            subtitle={`${formatMoney(unmatchedCash)} is taken off your total until you choose.`} />
        </View>
      ) : null}
      {toReview > 0 ? (
        <View style={styles.box}>
          <ListRow icon="time-outline" divider={false} onPress={onAtmHistory}
            title={`Review old cash withdrawals (${toReview})`} subtitle="They still count as spending. Nothing changes until you choose." />
        </View>
      ) : anyHistory ? (
        <ListRow icon="time-outline" title="Old cash withdrawals" subtitle="Review or undo" onPress={onAtmHistory} />
      ) : null}
    </Section>
  )
}
