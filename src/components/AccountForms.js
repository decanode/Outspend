import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { Sheet, Field, Button, Chip, DateField } from './ui'
import { currencySymbolFor } from '../regions'
import { useTheme } from '../theme/ThemeContext'
import { parseAmount, parseSignedAmount, toDateInput, parseDateInput } from '../utils/format'
import { fieldAmount } from '../services/EntryInput'
import { pickedBillingDate } from '../services/SubscriptionDetector'

const ACCOUNT_TYPES = [['SAVINGS', 'Savings'], ['WALLET', 'Wallet'], ['CASH', 'Cash']]

const validLast4 = (v) => !v || /^\d{4}$/.test(v)

const Err = ({ text }) => {
  const { colors, type, spacing } = useTheme()
  if (!text) return null
  return <Text style={[type.body, { color: colors.alert, marginBottom: spacing.sm }]} accessibilityLiveRegion="polite">{text}</Text>
}

export const AccountForm = (props) => (props.visible ? <AccountFormBody {...props} /> : null)

function AccountFormBody({ visible, onClose, onSave, onDelete, account }) {
  const [name, setName] = useState(account ? account.name : '')
  const [type, setType] = useState(account ? account.type : 'SAVINGS')
  const [balance, setBalance] = useState(account ? fieldAmount(account.balance) : '')
  const [last4, setLast4] = useState(account && account.last4 ? account.last4 : '')
  const [error, setError] = useState('')

  const submit = () => {
    if (!name.trim()) return setError('Give the account a name.')
    const bal = balance.trim() === '' ? 0 : parseSignedAmount(balance)
    if (!Number.isFinite(bal)) return setError('Balance must be a number.')
    if (!validLast4(last4)) return setError('Last 4 digits must be exactly 4 numbers.')
    onSave({ name, type, balance: bal, last4: last4 || null })
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={account ? 'Edit account' : 'Add account'}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Everyday savings" style={{ marginBottom: 12 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {ACCOUNT_TYPES.map(([k, l]) => <Chip key={k} label={l} selected={type === k} onPress={() => setType(k)} />)}
      </View>
      {!account && <Field label={`Opening balance (${currencySymbolFor()})`} value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="0" style={{ marginBottom: 12 }} />}
      <Field label="Last 4 digits (matches bank SMS to this account)" value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={4} style={{ marginBottom: 12 }} />
      <Err text={error} />
      <Button title="Save" onPress={submit} />
      {account && onDelete ? <Button title="Delete account" variant="danger" onPress={onDelete} style={{ marginTop: 8 }} /> : null}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: 4 }} />
    </Sheet>
  )
}

export const CardForm = (props) => (props.visible ? <CardFormBody {...props} /> : null)

function CardFormBody({ visible, onClose, onSave, onDelete, card }) {
  const [name, setName] = useState(card ? card.name : '')
  const [limit, setLimit] = useState(card ? fieldAmount(card.limit) : '')
  const [last4, setLast4] = useState(card && card.last4 ? card.last4 : '')
  const [day, setDay] = useState(card && card.billing_day ? String(card.billing_day) : '1')
  const [owed, setOwed] = useState('')
  const [error, setError] = useState('')

  const submit = () => {
    const lim = parseAmount(limit)
    const d = parseInt(day, 10)
    if (!name.trim()) return setError('Give the card a name.')
    if (!lim) return setError('Enter the credit limit.')
    if (!(d >= 1 && d <= 28)) return setError('Billing day must be between 1 and 28.')
    if (!validLast4(last4)) return setError('Last 4 digits must be exactly 4 numbers.')
    const values = { name, limit: lim, last4: last4 || null, billing_day: d }
    if (!card && owed.trim() !== '') {
      const due = parseSignedAmount(owed)
      if (!Number.isFinite(due)) return setError('The amount you owe must be a number.')
      values.opening_due = due
    }
    onSave(values)
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={card ? 'Edit card' : 'Add credit card'}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Cashback card" style={{ marginBottom: 12 }} />
      <Field label={`Credit limit (${currencySymbolFor()})`} value={limit} onChangeText={setLimit} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />
      <Field label="Last 4 digits" value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={4} style={{ marginBottom: 12 }} />
      <Field label="Billing cycle starts on day (1-28)" value={day} onChangeText={setDay} keyboardType="number-pad" maxLength={2} style={{ marginBottom: 12 }} />
      {!card && <Field label={`Amount you owe now (${currencySymbolFor()}, optional)`} value={owed} onChangeText={setOwed} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />}
      <Err text={error} />
      <Button title="Save" onPress={submit} />
      {card && onDelete ? <Button title="Delete card" variant="danger" onPress={onDelete} style={{ marginTop: 8 }} /> : null}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: 4 }} />
    </Sheet>
  )
}

export const SubscriptionForm = (props) => (props.visible ? <SubscriptionFormBody {...props} /> : null)

function SubscriptionFormBody({ visible, onClose, onSave, subscription, group: initialGroup = 'SUB' }) {
  const [group, setGroup] = useState(initialGroup)
  const [name, setName] = useState(subscription ? subscription.name : '')
  const [amount, setAmount] = useState(subscription ? fieldAmount(subscription.amount) : '')
  const [cycle, setCycle] = useState(subscription ? subscription.billing_cycle : 'MONTHLY')
  const [date, setDate] = useState(() => toDateInput(subscription ? subscription.next_billing_date : Date.now() + 30 * 86400000))
  const storedTrial = subscription?.trial_end || null
  const [trial, setTrial] = useState(() => (storedTrial ? toDateInput(storedTrial) : ''))
  const [error, setError] = useState('')

  const submit = () => {
    const amt = parseAmount(amount)
    const when = pickedBillingDate(date, subscription, new Date().setHours(12, 0, 0, 0))
    if (!name.trim()) return setError('Give it a name.')
    if (!amt) return setError('Enter the amount.')
    if (!when) return setError('Date must be a real date like 2026-11-05.')
    let trialEnd = null
    if (trial && group === 'SUB') {
      trialEnd = storedTrial && trial === toDateInput(storedTrial) ? storedTrial : parseDateInput(trial, new Date().setHours(12, 0, 0, 0))
    }
    onSave({ name, amount: amt, billing_cycle: cycle, next_billing_date: when, trial_end: trialEnd, group })
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={subscription ? 'Edit EMI or subscription' : 'Add EMI or subscription'}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="EMI or loan" selected={group === 'EMI'} onPress={() => setGroup('EMI')} />
        <Chip label="Subscription or bill" selected={group === 'SUB'} onPress={() => setGroup('SUB')} />
      </View>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Netflix" style={{ marginBottom: 12 }} />
      <Field label={`Amount (${currencySymbolFor()})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="Monthly" selected={cycle === 'MONTHLY'} onPress={() => setCycle('MONTHLY')} />
        <Chip label="Yearly" selected={cycle === 'YEARLY'} onPress={() => setCycle('YEARLY')} />
      </View>
      <DateField label="Next billing date" value={date} onChange={setDate} style={{ marginBottom: 12 }} />
      {group === 'SUB' ? (
        <View style={{ marginBottom: 12 }}>
          <DateField label="Free trial ends (optional)" value={trial} onChange={setTrial} placeholder="No free trial" />
          {trial ? <Button title="Remove free trial date" variant="ghost" onPress={() => setTrial('')} /> : null}
        </View>
      ) : null}
      <Err text={error} />
      <Button title="Save" onPress={submit} />
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: 4 }} />
    </Sheet>
  )
}

export const CashCountForm = (props) => (props.visible ? <CashCountFormBody {...props} /> : null)

function CashCountFormBody({ visible, onClose, onSave }) {
  const [cash, setCash] = useState('')
  const [error, setError] = useState('')
  const submit = () => {
    const value = parseSignedAmount(cash)
    if (!Number.isFinite(value) || value < 0) return setError('Type the cash you counted, 0 or more.')
    setError('')
    onSave(value)
  }
  return (
    <Sheet visible={visible} onClose={onClose} title="Count your cash">
      <Field label={`Cash you have now (${currencySymbolFor()})`} value={cash} onChangeText={setCash} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />
      <Err text={error} />
      <Button title="Save cash count" onPress={submit} />
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: 4 }} />
    </Sheet>
  )
}

export const WithdrawalForm = (props) => (props.visible ? <WithdrawalFormBody {...props} /> : null)

/** accounts: bank and wallet accounts the cash may have come from. */
function WithdrawalFormBody({ visible, onClose, onSave, accounts }) {
  const [amount, setAmount] = useState('')
  const [from, setFrom] = useState(null)
  const [error, setError] = useState('')
  const submit = () => {
    const value = parseAmount(amount)
    if (!value) return setError('Enter an amount greater than 0.')
    setError('')
    onSave({ amount: value, fromAccountId: from })
  }
  return (
    <Sheet visible={visible} onClose={onClose} title="Record ATM withdrawal">
      <Field label={`Amount (${currencySymbolFor()})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="Not sure" selected={!from} onPress={() => setFrom(null)} />
        {accounts.map(a => <Chip key={a.id} label={a.name} selected={from === a.id} onPress={() => setFrom(a.id)} />)}
      </View>
      <Err text={error} />
      <Button title="Record withdrawal" onPress={submit} />
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: 4 }} />
    </Sheet>
  )
}
