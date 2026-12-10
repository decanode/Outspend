import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { Sheet, Field, Button, Chip, DateField } from './ui'
import { currencySymbolFor, getRegion } from '../regions'
import { banksFor } from '../regions/banks'
import { splitList } from '../services/AccountMatcher'
import { useTheme } from '../theme/ThemeContext'
import { parseAmount, parseSignedAmount, toDateInput, parseDateInput } from '../utils/format'
import { fieldAmount } from '../services/EntryInput'
import { pickedBillingDate } from '../services/SubscriptionDetector'

const ACCOUNT_TYPES = [['SAVINGS', 'Savings'], ['WALLET', 'Wallet'], ['CASH', 'Cash']]

const Err = ({ text }) => {
  const { colors, type, spacing } = useTheme()
  if (!text) return null
  return <Text style={[type.body, { color: colors.alert, marginBottom: spacing.sm }]} accessibilityLiveRegion="polite">{text}</Text>
}

/** Bank and its short names. Tapping a listed bank fills both; any other bank can be typed. */
function BankFields({ bank, aliases, onBank, onAliases }) {
  const typed = bank.trim().toLowerCase()
  const listed = banksFor(getRegion().id)
  const exact = listed.find(b => b.name.toLowerCase() === typed)
  const offered = exact ? [exact] : listed.filter(b => !typed || `${b.name} ${b.short}`.toLowerCase().includes(typed)).slice(0, 8)
  return (
    <>
      <Field label="Bank name" value={bank} onChangeText={onBank} placeholder="Your bank" style={{ marginBottom: 8 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {offered.map(b => <Chip key={b.name} label={b.short} selected={exact === b} onPress={() => { onBank(b.name); onAliases(b.short) }} />)}
      </View>
      <Field label="Short names used in messages (separate with commas)" value={aliases} onChangeText={onAliases}
        autoCapitalize="characters" style={{ marginBottom: 12 }} />
    </>
  )
}

const validEnding = (v) => !v || /^\d{3,6}$/.test(v)
const defaultName = (name, aliases, bank, kind) => name.trim() || `${splitList(aliases)[0] || bank.trim()} ${kind}`.trim()

/** account: the row being edited. initial: what to prefill for a new one (from a message suggestion). */
export const AccountForm = (props) => (props.visible ? <AccountFormBody {...props} /> : null)

function AccountFormBody({ visible, onClose, onSave, onDelete, account, initial = {} }) {
  const from = account || initial
  const [name, setName] = useState(from.name || '')
  const [type, setType] = useState(from.type || 'SAVINGS')
  const [bank, setBank] = useState(from.bank || '')
  const [aliases, setAliases] = useState(from.aliases || '')
  const [balance, setBalance] = useState('')
  const [last4, setLast4] = useState(from.last4 || from.digits || '')
  const [debit, setDebit] = useState(from.card_digits || '')
  const [error, setError] = useState('')
  const cash = type === 'CASH'

  const submit = () => {
    if (!cash && !bank.trim() && !name.trim()) return setError('Enter the bank name.')
    if (cash && !name.trim()) return setError('Give the account a name.')
    if (!cash && !validEnding(last4.trim())) return setError('Enter the last 3 to 6 digits of the account number.')
    const cards = splitList(debit)
    if (!cash && cards.some(d => !validEnding(d))) return setError('Enter the last 3 to 6 digits of each debit card, separated by commas.')
    const values = {
      name: defaultName(name, aliases, bank, type === 'WALLET' ? 'wallet' : 'account'), type,
      bank: cash ? null : bank.trim() || null, aliases: cash ? null : splitList(aliases).join(', ') || null,
      last4: cash ? null : last4.trim() || null, card_digits: cash ? null : cards.join(', ') || null,
    }
    if (!account) {
      const typed = balance.trim()
      const amount = typed === '' ? 0 : parseSignedAmount(typed)
      if (!Number.isFinite(amount)) return setError('Balance must be a number.')
      // A blank balance is not zero: the account stays out of your total until one is typed.
      Object.assign(values, { balance: amount, no_balance: !cash && typed === '' })
    }
    onSave(values)
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={account ? 'Edit account' : 'Add bank account'}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {ACCOUNT_TYPES.map(([k, l]) => <Chip key={k} label={l} selected={type === k} onPress={() => setType(k)} />)}
      </View>
      {cash ? null : (
        <>
          <BankFields bank={bank} aliases={aliases} onBank={setBank} onAliases={setAliases} />
          <Field label="Account number: last digits" value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={6} placeholder="As shown in bank SMS" style={{ marginBottom: 12 }} />
          <Field label="Debit card last digits (optional)" value={debit} onChangeText={setDebit} keyboardType="numbers-and-punctuation" placeholder="More than one: use commas" style={{ marginBottom: 12 }} />
        </>
      )}
      <Field label={cash ? 'Name' : 'Name (optional)'} value={name} onChangeText={setName} placeholder={cash ? 'Cash' : 'Salary account'} style={{ marginBottom: 12 }} />
      {!account && <Field label={`Balance now (${currencySymbolFor()}, optional)`} value={balance} onChangeText={setBalance} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />}
      <Err text={error} />
      <Button title="Save" onPress={submit} />
      {account && onDelete ? <Button title="Delete account" variant="danger" onPress={onDelete} style={{ marginTop: 8 }} /> : null}
      <Button title="Cancel" variant="ghost" onPress={onClose} style={{ marginTop: 4 }} />
    </Sheet>
  )
}

export const CardForm = (props) => (props.visible ? <CardFormBody {...props} /> : null)

function CardFormBody({ visible, onClose, onSave, onDelete, card, initial = {} }) {
  const from = card || initial
  const [name, setName] = useState(from.name || '')
  const [bank, setBank] = useState(from.bank || '')
  const [aliases, setAliases] = useState(from.aliases || '')
  const [limit, setLimit] = useState(card && card.limit ? fieldAmount(card.limit) : '')
  const [last4, setLast4] = useState(from.last4 || from.digits || '')
  const [day, setDay] = useState(card && card.billing_day ? String(card.billing_day) : '1')
  const [owed, setOwed] = useState('')
  const [error, setError] = useState('')

  const submit = () => {
    const lim = limit.trim() === '' ? 0 : parseAmount(limit)
    const d = parseInt(day, 10)
    if (!bank.trim() && !name.trim()) return setError('Enter the bank name.')
    if (limit.trim() !== '' && !lim) return setError('The credit limit must be a number above 0.')
    if (!(d >= 1 && d <= 28)) return setError('Billing day must be between 1 and 28.')
    if (!validEnding(last4.trim())) return setError('Enter the last 3 to 6 digits of the card.')
    const values = {
      name: defaultName(name, aliases, bank, 'card'), bank: bank.trim() || null, aliases: splitList(aliases).join(', ') || null,
      limit: lim, last4: last4.trim() || null, billing_day: d,
    }
    if (!card && owed.trim() !== '') {
      const due = parseSignedAmount(owed)
      if (!Number.isFinite(due)) return setError('The amount you owe must be a number.')
      values.opening_due = due
    }
    onSave(values)
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={card ? 'Edit card' : 'Add credit card'}>
      <BankFields bank={bank} aliases={aliases} onBank={setBank} onAliases={setAliases} />
      <Field label="Card number: last digits" value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={6} placeholder="As shown in card SMS" style={{ marginBottom: 12 }} />
      <Field label="Name (optional)" value={name} onChangeText={setName} placeholder="Cashback card" style={{ marginBottom: 12 }} />
      <Field label={`Credit limit (${currencySymbolFor()}, optional)`} value={limit} onChangeText={setLimit} keyboardType="decimal-pad" style={{ marginBottom: 12 }} />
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
