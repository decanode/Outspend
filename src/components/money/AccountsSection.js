import React from 'react'
import { View, Text } from 'react-native'
import { ListRow } from '../kit'
import { dueAmount, signedMoney } from '../../services/MoneyView'
import { formatMoney } from '../../regions'
import { Section, useMoneyStyles, useToneColor } from './parts'

const ICONS = { SAVINGS: 'business-outline', WALLET: 'wallet-outline', CASH: 'cash-outline' }

/** Account, cash pocket and card rows, then anything about them that needs a decision. */
// part: 'savings' (accounts, cash and what needs deciding about them), 'cards' (credit cards), or both when left out.
export default function AccountsSection({ part, summary, activity, onUnlinked, atm, onAccount, onCard, onUnmatched, onAtmHistory }) {
  const styles = useMoneyStyles()
  const tone = useToneColor()
  const { accountRows, cardRows, unmatched, unmatchedCash } = summary
  const toReview = atm.candidates.filter(c => !c.blocked).length
  const anyHistory = atm.candidates.length > 0 || atm.applied.length > 0
  const showAccounts = part !== 'cards'
  const showCards = part !== 'savings'
  if ((!showAccounts || (!accountRows.length && !anyHistory)) && (!showCards || !cardRows.length)) return null

  const status = (s, id) => (
    <Text style={{ color: tone(s.tone) }}>
      {s.text}
      {activity && activity.byId[id] ? <Text style={{ color: tone('mute') }}>{`\n${activity.byId[id].line}`}</Text> : null}
    </Text>
  )

  return (
    <Section title={part === 'savings' ? 'Savings and cash' : part === 'cards' ? 'Credit cards' : undefined}>
      {showAccounts ? accountRows.map(r => (
        <ListRow key={r.id} icon={ICONS[r.account.type] || 'wallet-outline'} title={r.account.name} subtitle={status(r.status, r.id)}
          trailing={r.account.no_balance ? 'Not set' : signedMoney(r.balance)} onPress={() => onAccount(r.id)} />
      )) : null}
      {showCards ? cardRows.map(r => {
        const due = dueAmount(r.due.outstanding)
        return (
          <ListRow key={r.id} icon="card-outline" title={r.card.name} subtitle={status(r.status, r.id)}
            trailing={due.text} trailingColor={tone(due.tone)} onPress={() => onCard(r.id)} />
        )
      }) : null}
      {showAccounts && activity && activity.unlinked > 0 && (accountRows.some(r => r.account.type !== 'CASH') || cardRows.length > 0) ? (
        <ListRow icon="help-circle-outline" onPress={onUnlinked} title={`Payments with no account (${activity.unlinked})`}
          subtitle={`${activity.label}. Add the missing account, or open a payment and choose one.`} />
      ) : null}
      {showAccounts && unmatched.length > 0 ? (
        <View style={styles.box}>
          <ListRow icon="alert-circle-outline" divider={false} onPress={onUnmatched}
            title={`Which account was this cash from? (${unmatched.length})`}
            subtitle={`${formatMoney(unmatchedCash)} is taken off your total until you choose.`} />
        </View>
      ) : null}
      {showAccounts && toReview > 0 ? (
        <View style={styles.box}>
          <ListRow icon="time-outline" divider={false} onPress={onAtmHistory}
            title={`Review old cash withdrawals (${toReview})`} subtitle="They still count as spending. Nothing changes until you choose." />
        </View>
      ) : showAccounts && anyHistory ? (
        <ListRow icon="time-outline" title="Old cash withdrawals" subtitle="Review or undo" onPress={onAtmHistory} />
      ) : null}
    </Section>
  )
}
