import React, { useState } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { Section, TextButton } from '../money/parts'
import Figures from './Figures'
import usePassStyles from './styles'
import { splitRecords, nextStep, whoLine, figures } from '../../services/PassView'

const RecordCard = ({ summary, onOpen }) => {
  const styles = usePassStyles()
  const record = summary.record
  const spoken = [record.title, ...figures(summary).map(f => `${f.label} ${f.value}`), nextStep(summary), 'Open record'].join('. ')
  return (
    <TouchableOpacity style={styles.card} onPress={() => onOpen(summary.id)} accessibilityRole="button" accessibilityLabel={spoken}>
      <Text style={styles.strong}>{record.title}</Text>
      {whoLine(record) ? <Text style={styles.note}>{whoLine(record)}</Text> : null}
      <Figures summary={summary} />
      <Text style={styles.strong}>{nextStep(summary)}</Text>
    </TouchableOpacity>
  )
}

export default function PassSection({ summaries, onOpen, onStart }) {
  const styles = usePassStyles()
  const [expanded, setExpanded] = useState(false)
  const { open, closed } = splitRecords(summaries)
  return (
    <Section title="Money passing through">
      {!summaries.length ? (
        <Text style={styles.note}>Borrowed money for someone else? Keep a record, so it does not look like your own spending or income.</Text>
      ) : null}
      {open.map(s => <RecordCard key={s.id} summary={s} onOpen={onOpen} />)}
      {expanded ? <View>{closed.map(s => <RecordCard key={s.id} summary={s} onOpen={onOpen} />)}</View> : null}
      {closed.length ? (
        <TextButton title={expanded ? 'Hide closed' : `See all (${closed.length} closed)`}
          accessibilityLabel={expanded ? 'Hide closed records' : `See all, including ${closed.length} closed records`}
          onPress={() => setExpanded(!expanded)} />
      ) : null}
      <TextButton title="Start a record" accessibilityLabel="Start a money passing through record" onPress={onStart} />
    </Section>
  )
}
