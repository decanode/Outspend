import React, { useEffect, useState } from 'react'
import { View, Text } from 'react-native'
import { Sheet, Field, Button, Chip } from './ui'
import { makeStyles } from '../theme/ThemeContext'
import { currencyInfo, currencySymbolFor, getRegion, homeCurrency } from '../regions'
import { formatMoney } from '../services/Analytics'
import { myShareAfterSplit } from '../services/Planning'
import { amountToInput } from '../services/EntryInput'
import { fetchSplitsFor, setSplits, clearSplits } from '../data/splits'
import { parseAmount } from '../utils/format'
import { buzz } from '../services/Haptics'

/**
 * Record who else a payment was for. Their parts are tracked as money owed to you, and
 * Analytics counts only your own share.
 */
export default function SplitSheet({ transaction: tx, onClose, onChanged }) {
  const styles = useStyles()
  const [rows, setRows] = useState([{ person: '', amount: '' }])
  const [settledTotal, setSettledTotal] = useState(0)
  const [error, setError] = useState('')
  const decimals = currencyInfo(tx.currency || homeCurrency()).decimals
  const asInput = (amount) => amountToInput(amount, { decimal: getRegion().decimal, decimals })
  const money = (amount) => formatMoney(amount, tx.currency)

  useEffect(() => {
    let alive = true
    const format = { decimal: getRegion().decimal, decimals: currencyInfo(tx.currency || homeCurrency()).decimals }
    fetchSplitsFor(tx.id).then(existing => {
      if (!alive) return
      const open = existing.filter(s => !s.is_settled)
      setSettledTotal(existing.filter(s => s.is_settled).reduce((s, x) => s + x.amount, 0))
      if (open.length) setRows(open.map(s => ({ person: s.person, amount: amountToInput(s.amount, format) })))
    })
    return () => { alive = false }
  }, [tx.id, tx.currency])

  const parsed = rows.map(r => parseAmount(r.amount))
  const filled = rows.filter((r, i) => r.person.trim() && parsed[i])
  const share = myShareAfterSplit(tx.amount, [...filled.map(r => parseAmount(r.amount)), ...(settledTotal > 0 ? [settledTotal] : [])])

  const update = (i, patch) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))

  const splitEqually = () => {
    const people = rows.filter(r => r.person.trim())
    if (!people.length) return setError('Add at least one name first.')
    const unit = Math.pow(10, decimals)
    const each = Math.floor((tx.amount / (people.length + 1)) * unit) / unit
    setRows(rows.map(r => (r.person.trim() ? { ...r, amount: asInput(each) } : r)))
    setError('')
  }

  const save = async () => {
    if (!filled.length) return setError('Add a name and an amount for at least one person.')
    if (share === null) return setError(`Their parts can't add up to more than ${money(tx.amount)}.`)
    const ok = await setSplits(tx, filled.map(r => ({ person: r.person, amount: parseAmount(r.amount) })))
    if (!ok) return setError('Those amounts do not fit this payment.')
    buzz()
    if (onChanged) onChanged()
    onClose()
  }

  const clear = async () => {
    await clearSplits(tx)
    if (onChanged) onChanged()
    onClose()
  }

  return (
    <Sheet visible onClose={onClose} title={`Split ${money(tx.amount)}`}>
      <Text style={styles.hint}>Add the people who owe you a part of this payment.</Text>
      {rows.map((r, i) => (
        <View key={i} style={styles.row}>
          <Field placeholder="Name" accessibilityLabel={`Name of person ${i + 1}`} value={r.person} onChangeText={(v) => update(i, { person: v })} style={styles.name} />
          <Field placeholder={currencySymbolFor(tx.currency)} accessibilityLabel={`Amount owed by ${r.person.trim() || `person ${i + 1}`}`}
            keyboardType="decimal-pad" value={r.amount} onChangeText={(v) => update(i, { amount: v })} style={styles.part} />
        </View>
      ))}
      <View style={styles.chips}>
        <Chip label="+ Add person" onPress={() => setRows([...rows, { person: '', amount: '' }])} />
        <Chip label="Split equally" onPress={splitEqually} />
      </View>
      <Text style={[styles.share, share === null && styles.alert]} accessibilityLiveRegion="polite">
        {share === null ? 'Parts are more than the payment.' : `Your share: ${money(share)}`}
      </Text>
      {error ? <Text style={[styles.error, styles.alert]} accessibilityLiveRegion="assertive">{error}</Text> : null}
      <Button title="Save split" onPress={save} />
      {tx.my_share !== null && tx.my_share !== undefined ? <Button title="Remove split" variant="danger" onPress={clear} style={styles.gap} /> : null}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.caption, color: colors.mute, marginBottom: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  name: { flex: 2 },
  part: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  share: { ...type.bodyLargeBold, color: colors.good, marginVertical: spacing.md },
  error: { ...type.body, marginBottom: spacing.sm },
  alert: { color: colors.alert },
  gap: { marginTop: spacing.sm },
}))
