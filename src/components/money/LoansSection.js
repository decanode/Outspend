// The user's own loans (N19). Shown apart: never taken off "money you have right now".
import React from 'react'
import { Text } from 'react-native'
import { Button } from '../ui'
import { ListRow } from '../kit'
import { totalText } from '../../services/Loans'
import { Section, useMoneyStyles } from './parts'

export default function LoansSection({ summary, onOpen, onAdd }) {
  const styles = useMoneyStyles()
  const total = totalText(summary)
  return (
    <Section title="Loans">
      {total ? <Text style={styles.strong}>{total}</Text> : null}
      {total || summary.inCard ? (
        <Text style={styles.note}>
          Not taken off your money.{summary.inCard ? ' Debts in a card due are left out of this total.' : ''}
        </Text>
      ) : null}
      {summary.views.map(v => {
        const subtitle = v.inCardDues ? `${v.owedText}. In ${v.cardName} dues` : v.owedText
        return (
          <ListRow key={v.id} icon={v.closed ? 'checkmark-circle-outline' : 'business-outline'} title={v.lender} subtitle={subtitle}
            accessibilityLabel={`${v.lender}. ${subtitle}. Open loan.`} onPress={() => onOpen(v.id)} />
        )
      })}
      <Button title="Add a loan" onPress={onAdd} style={styles.gap} />
    </Section>
  )
}
