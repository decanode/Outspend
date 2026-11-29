// Mark a payment as an EMI or subscription (N16), or change the group of the one it belongs to.
import React, { useState } from 'react'
import { Text } from 'react-native'
import { Sheet, Button } from '../ui'
import { SegmentedControl } from '../kit'
import { makeStyles } from '../../theme/ThemeContext'
import { candidateFromPayment, GROUP_IDS, GROUP_CHOICES } from '../../services/RecurringView'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'

const GROUPS = GROUP_IDS.map(value => ({ value, label: GROUP_CHOICES[value] }))
const CYCLES = [{ value: 'MONTHLY', label: 'Monthly' }, { value: 'YEARLY', label: 'Yearly' }]

/**
 * tracked: { sub, group } when this payment already belongs to a tracked item.
 * others: tracked items with the same payee name at another amount.
 */
export default function RepeatSheet({ tx, tracked, others, onTrack, onGroup, onClose }) {
  const styles = useStyles()
  const [cycle, setCycle] = useState('MONTHLY')
  const candidate = candidateFromPayment(tx, cycle)
  const [group, setGroup] = useState(tracked ? tracked.group : candidate?.group || 'SUB')
  const [busy, setBusy] = useState(false)

  let body
  if (tracked) {
    body = (
      <>
        <Text style={styles.text}>{tracked.sub.cancelled_at ? 'Marked cancelled' : 'Tracked'} as {tracked.sub.name}, {formatMoney(tracked.sub.amount)}. To change it, open Money, then Every month.</Text>
        <SegmentedControl options={GROUPS} value={group} onChange={(value) => { setGroup(value); onGroup(tracked.sub.id, value) }} />
      </>
    )
  } else if (!candidate || candidate.problem === 'unnamed') {
    body = <Text style={styles.text}>Give this payment a name first. Later payments are matched to it by name.</Text>
  } else {
    body = (
      <>
        {others.length ? (
          <Text style={styles.warn}>
            You already track {others.map(s => `${s.name} (${formatMoney(s.amount)})`).join(', ')}. Add this only if it is a different bill, or it is counted twice.
          </Text>
        ) : null}
        <SegmentedControl options={GROUPS} value={group} onChange={setGroup} accessibilityLabel="Group" />
        <SegmentedControl options={CYCLES} value={cycle} onChange={setCycle} accessibilityLabel="How often" />
        <Text style={styles.text}>
          {formatMoney(candidate.amount)} {cycle.toLowerCase()}. Next on {formatDate(candidate.nextDate)}, with a reminder 3 days before.
        </Text>
        <Button title="Track" variant="primary" disabled={busy} onPress={() => { setBusy(true); onTrack({ ...candidate, group }) }} />
      </>
    )
  }

  return (
    <Sheet visible onClose={onClose} title="EMI or subscription">
      {body}
      <Button title="Close" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  text: { ...type.body, color: colors.ink, marginVertical: spacing.sm },
  warn: { ...type.bodyBold, color: colors.alert, marginBottom: spacing.sm },
}))
