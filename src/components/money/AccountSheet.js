import React, { useState } from 'react'
import { View, Text } from 'react-native'
import { Sheet, Field, Button } from '../ui'
import { signedMoney } from '../../services/MoneyView'
import { formatDateTime, parseSignedAmount } from '../../utils/format'
import { formatMoney } from '../../regions'
import { useMoneyStyles, useToneColor } from './parts'

/** One account or the cash pocket: balance check, adjust or count, view, edit. Mount only while open. */
export default function AccountSheet({ row, activity, onClose, onAdjust, onUseBank, onView, onEdit, onWithdrawal, onUsePocket }) {
  const styles = useMoneyStyles()
  const tone = useToneColor()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const { account, balance, check, isPocket, status } = row
  const cash = account.type === 'CASH'

  const submit = () => {
    const value = parseSignedAmount(input)
    if (!Number.isFinite(value)) return setError(cash ? 'Type the cash you counted.' : 'Type the balance shown by your bank.')
    if (cash && value < 0) return setError('Counted cash cannot be below zero.')
    setError('')
    onAdjust(row, value, () => setInput(''))
  }

  return (
    <Sheet visible onClose={onClose} title={account.name}>
      <Text style={styles.big}>{account.no_balance ? 'Balance not set' : signedMoney(balance)}</Text>
      <Text style={[styles.text, { color: tone(status.tone) }]}>{status.text}</Text>
      {activity && activity.byId[account.id] ? <Text style={styles.note}>{activity.byId[account.id].line}</Text> : null}

      {check && check.status === 'gap' ? (
        <View style={styles.box}>
          <Text style={styles.text}>
            On {formatDateTime(check.at)} the bank SMS said {signedMoney(check.stated)}. The app had {signedMoney(check.appBalance)} at that time.
          </Text>
          <Button title="Use bank figure" onPress={() => onUseBank(row)} style={styles.gap} />
        </View>
      ) : null}
      {check && check.status === 'match' ? <Text style={styles.note}>Checked against the SMS of {formatDateTime(check.at)}.</Text> : null}
      {check && check.status === 'older' ? <Text style={styles.note}>The last bank SMS balance was {formatMoney(check.stated)} on {formatDateTime(check.at)}.</Text> : null}

      <Field label={cash ? 'Cash you have now' : 'Actual balance'} keyboardType="decimal-pad" value={input} onChangeText={setInput} style={styles.block} />
      {error ? <Text style={[styles.text, { color: tone('alert') }]} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title={cash ? 'Save cash count' : 'Adjust balance'} onPress={submit} style={styles.gap} />

      <Button title="View transactions" onPress={() => onView(account.id)} style={styles.block} />
      {isPocket ? <Button title="Record an ATM withdrawal" onPress={onWithdrawal} style={styles.gap} /> : null}
      {cash && !isPocket ? <Button title="Put ATM withdrawals here" onPress={() => onUsePocket(account)} style={styles.gap} /> : null}
      <Button title="Edit or delete" onPress={() => onEdit(account.id)} style={styles.gap} />
      <Button title="Close" variant="ghost" onPress={onClose} style={styles.gap} />
    </Sheet>
  )
}
