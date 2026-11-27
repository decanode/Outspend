import React, { useEffect, useState } from 'react'
import { View, Text } from 'react-native'
import { Sheet, Field, Button, Chip, DateField } from '../ui'
import { col, toPlain } from '../../data/util'
import { fieldAmount } from '../../services/EntryInput'
import {
  ROLE_LABELS, EXTRA_LABEL, ACCOUNT_NOTE, NO_ACCOUNT_BORROW_WARNING, needsNoAccountWarning,
  prefillSplit, checkSplit, restText,
} from '../../services/PassView'
import { formatMoney } from '../../regions'
import { toDateInput, parseDateInput, formatDate } from '../../utils/format'
import usePassStyles from './styles'

const asText = (n) => (n > 0 ? fieldAmount(n) : '')

/**
 * The amounts of one entry. Three uses:
 * - a payment: tx + available (most that may be used) + roles to choose from
 * - a hand entry: hand = true (date and optional account)
 * - changing amounts: leg (and available for a payment entry)
 * onSave({ role, principal, extra, timestamp, accountId })
 */
export default function LegForm({ title, summary, roles, role: firstRole, tx = null, available = null, hand = false, leg = null, saveLabel = 'Save', onSave, onClose }) {
  const styles = usePassStyles()
  const initial = (r) => {
    if (leg) return { principal: leg.principal, extra: leg.extra }
    if (!hand) return prefillSplit(summary, r, available)
    const due = r === 'RETURNED' ? summary.personOwes : r === 'REPAID' ? summary.youOwe : 0
    return { principal: due, extra: 0 }
  }
  const [role, setRole] = useState(firstRole)
  const [principal, setPrincipal] = useState(() => asText(initial(firstRole).principal))
  const [extra, setExtra] = useState(() => asText(initial(firstRole).extra))
  const [date, setDate] = useState(() => toDateInput(Date.now()))
  const [accountId, setAccountId] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (!hand) return undefined
    let alive = true
    col('accounts').query().fetch()
      .then(rows => { if (alive) setAccounts(rows.map(toPlain)) })
      .catch(e => console.error('Could not load accounts', e))
    return () => { alive = false }
  }, [hand])

  const pickRole = (next) => {
    const split = initial(next)
    setRole(next)
    setPrincipal(asText(split.principal))
    setExtra(asText(split.extra))
    setError('')
  }

  const checked = checkSplit(principal, extra, available)
  const rest = !leg && tx && checked.ok ? restText(checked.total, available) : ''

  const submit = () => {
    if (!checked.ok) return setError(checked.error)
    const timestamp = hand ? parseDateInput(date) : undefined
    if (hand && !timestamp) return setError('Choose a date.')
    onSave({ role, principal: checked.principal, extra: checked.extra, timestamp, accountId })
  }

  return (
    <Sheet visible onClose={onClose} title={title}>
      {tx ? <Text style={styles.note}>{tx.merchant}, {formatDate(tx.timestamp)}. Up to {formatMoney(available)} can be used.</Text> : null}
      {roles && roles.length > 1 ? (
        <View style={styles.block}>
          <Text style={styles.label}>What is this money?</Text>
          <View style={styles.wrap}>
            {roles.map(r => <Chip key={r} label={ROLE_LABELS[r]} selected={role === r} onPress={() => pickRole(r)} />)}
          </View>
        </View>
      ) : <Text style={[styles.strong, styles.block]}>{ROLE_LABELS[role]}</Text>}
      <Field label="Main amount (without interest or fee)" value={principal} onChangeText={setPrincipal} keyboardType="decimal-pad" placeholder="0" style={styles.block} />
      <Field label={`${EXTRA_LABEL} (leave empty if none)`} value={extra} onChangeText={setExtra} keyboardType="decimal-pad" placeholder="0" style={styles.block} />
      {rest ? <Text style={styles.note}>{rest}</Text> : null}
      {hand ? (
        <View style={styles.block}>
          <DateField label="Date" value={date} onChange={setDate} maximumDate={new Date()} style={styles.block} />
          <Text style={styles.label}>Account (optional)</Text>
          <View style={styles.wrap}>
            <Chip label="No account" selected={!accountId} onPress={() => setAccountId(null)} />
            {accounts.map(a => <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />)}
          </View>
          <Text style={styles.note}>{ACCOUNT_NOTE}</Text>
          {needsNoAccountWarning(role, accountId) ? <Text style={styles.warn} accessibilityLiveRegion="polite">{NO_ACCOUNT_BORROW_WARNING}</Text> : null}
        </View>
      ) : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="assertive">{error}</Text> : null}
      <Button title={saveLabel} onPress={submit} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}
