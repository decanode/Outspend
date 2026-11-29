// Add or edit a loan, and one loan's payments (N19). Nothing links without a tap.
import React, { useState } from 'react'
import { View, Text, Alert } from 'react-native'
import { Sheet, Field, Button, Chip, DateField } from '../ui'
import { ListRow } from '../kit'
import { SwitchLine } from '../KindSheet'
import { createLoan, updateLoan, deleteLoan, setLoanClosed, linkLoanPayment, updateLoanPayment, unlinkLoanPayment } from '../../data/loans'
import { loanProblemText, suggestLoanPayments, linkablePayments } from '../../services/Loans'
import { ownAmount } from '../../services/MoneyKind'
import { formatMoney, currencySymbolFor } from '../../regions'
import { formatDate, parseSignedAmount, toDateInput, parseDateInput } from '../../utils/format'
import { fieldAmount } from '../../services/EntryInput'
import { buzz } from '../../services/Haptics'
import { useMoneyStyles } from './parts'
import { useTheme } from '../../theme/ThemeContext'

const asText = (n) => (n === null || n === undefined ? '' : fieldAmount(n))
/** Blank = null (not known); NaN = not a usable amount. */
const optionalAmount = (text) => {
  if (!text.trim()) return null
  const n = parseSignedAmount(text)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}
const dateText = (ts) => (ts ? toDateInput(ts) : '')
const readDate = (text, stored) => {
  if (!text) return null
  return stored && text === toDateInput(stored) ? stored : parseDateInput(text, new Date().setHours(12, 0, 0, 0))
}

const Err = ({ text }) => {
  const styles = useMoneyStyles()
  const { colors } = useTheme()
  return text ? <Text style={[styles.strong, { color: colors.alert }]} accessibilityLiveRegion="polite">{text}</Text> : null
}

const Money = ({ label, value, onChangeText }) => {
  const styles = useMoneyStyles()
  return <Field label={`${label} (${currencySymbolFor()})`} value={value} onChangeText={onChangeText} keyboardType="decimal-pad" style={styles.gap} />
}

const OptionalDate = ({ label, value, onChange }) => {
  const styles = useMoneyStyles()
  return (
    <View style={styles.gap}>
      <DateField label={label} value={value} onChange={onChange} placeholder="Not set" />
      {value ? <Button title="Clear date" variant="ghost" onPress={() => onChange('')} accessibilityLabel={`Clear ${label}`} /> : null}
    </View>
  )
}

export function LoanForm({ loan, subs, cards, onSaved, onClose }) {
  const styles = useMoneyStyles()
  const [f, setF] = useState(() => ({
    lender: loan?.lender || '',
    owed: asText(loan?.owed_amount), owedDate: dateText(loan?.owed_at),
    borrowed: asText(loan?.borrowed), emi: asText(loan?.emi_amount),
    dueDay: loan?.due_day ? String(loan.due_day) : '', end: dateText(loan?.end_date),
    sub: loan?.subscription_id || null, card: loan?.card_id || null,
    inCard: loan?.in_card_dues !== false, remind: !!loan?.remind,
  }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (key) => (value) => setF(prev => ({ ...prev, [key]: value }))

  const submit = async () => {
    const owed = optionalAmount(f.owed)
    const borrowed = optionalAmount(f.borrowed)
    const emi = optionalAmount(f.emi)
    const day = f.dueDay.trim() ? Number(f.dueDay) : null
    const owedAt = owed === null ? null : readDate(f.owedDate, loan?.owed_at)
    if (!f.lender.trim()) return setError('Enter the lender.')
    if ([owed, borrowed, emi].some(Number.isNaN)) return setError('Amounts must be 0 or more.')
    if (owed !== null && !owedAt) return setError('Pick the date on the statement.')
    if (owedAt && owedAt > new Date().setHours(23, 59, 59, 999)) return setError('The statement date cannot be in the future.')
    if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return setError('Due day is 1 to 31.')
    const fields = {
      lender: f.lender.trim(), owed_amount: owed, owed_at: owedAt, borrowed, emi_amount: emi, due_day: day,
      end_date: readDate(f.end, loan?.end_date), subscription_id: f.sub, card_id: f.card,
      in_card_dues: f.card ? f.inCard : null, remind: !!(f.remind && day),
    }
    setBusy(true)
    try {
      if (loan) await updateLoan(loan.id, fields)
      const id = loan ? loan.id : (await createLoan(fields)).id
      buzz()
      onSaved(id, fields)
    } catch (e) {
      console.error('Could not save the loan', e)
      setBusy(false)
      setError('That could not be saved.')
    }
  }

  const choose = (title, items, key) => (items.length ? (
    <View style={styles.gap}>
      <Text style={styles.note}>{title}</Text>
      <View style={styles.wrap}>
        <Chip label="None" selected={!f[key]} onPress={() => set(key)(null)} />
        {items.map(i => <Chip key={i.id} label={i.name} selected={f[key] === i.id} onPress={() => set(key)(i.id)} />)}
      </View>
    </View>
  ) : null)

  return (
    <Sheet visible onClose={onClose} title={loan ? 'Edit loan' : 'Add a loan'}>
      <Field label="Lender" value={f.lender} onChangeText={set('lender')} placeholder="Example Bank" />
      <Money label="Still owed, from the lender's statement" value={f.owed} onChangeText={set('owed')} />
      {f.owed.trim() ? <OptionalDate label="Statement date" value={f.owedDate} onChange={set('owedDate')} /> : null}
      <Money label="Amount borrowed" value={f.borrowed} onChangeText={set('borrowed')} />
      <Money label="EMI" value={f.emi} onChangeText={set('emi')} />
      <Field label="Due day of the month" value={f.dueDay} onChangeText={set('dueDay')} keyboardType="number-pad" maxLength={2} style={styles.gap} />
      {f.dueDay.trim() ? <SwitchLine label="Remind me 3 days before" value={f.remind} onValueChange={set('remind')} /> : null}
      <OptionalDate label="Expected end" value={f.end} onChange={set('end')} />
      {choose('Tracked EMI', subs.filter(s => !s.cancelled_at), 'sub')}
      {choose('Card this debt is on', cards, 'card')}
      {f.card ? <SwitchLine label="Already in the card's due" value={f.inCard} onValueChange={set('inCard')} /> : null}
      <Err text={error} />
      <Button title="Save" onPress={submit} disabled={busy} style={styles.gap} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

/** Principal, interest and fee of one payment. Blank stays "not known": nothing is prefilled. */
function Parts({ payment, saveLabel, onSave, onUnlink, onBack }) {
  const styles = useMoneyStyles()
  const [principal, setPrincipal] = useState(asText(payment.principal))
  const [interest, setInterest] = useState(asText(payment.interest))
  const [fee, setFee] = useState(asText(payment.fee))
  const [error, setError] = useState('')
  const submit = async () => {
    const parts = { principal: optionalAmount(principal), interest: optionalAmount(interest), fee: optionalAmount(fee) }
    if (Object.values(parts).some(Number.isNaN)) return setError(loanProblemText('amount'))
    setError(await onSave(parts) || '')
  }
  return (
    <>
      <Text style={styles.big}>{formatMoney(payment.amount)}</Text>
      <Text style={styles.note}>{payment.merchant}, {formatDate(payment.at)}. Leave blank what you do not know.</Text>
      <Money label="Principal" value={principal} onChangeText={setPrincipal} />
      <Money label="Interest" value={interest} onChangeText={setInterest} />
      <Money label="Fee" value={fee} onChangeText={setFee} />
      <Err text={error} />
      <Button title={saveLabel} onPress={submit} style={styles.gap} />
      {onUnlink ? <Button title="Unlink" variant="danger" onPress={onUnlink} style={styles.gap} /> : null}
      <Button title="Back" variant="ghost" onPress={onBack} />
    </>
  )
}

const paymentLine = (p) => {
  if (p.problem) return `Not counted. ${loanProblemText(p.problem)}`
  const named = [['Principal', p.principal], ['interest', p.interest], ['fee', p.fee]]
    .filter(([, v]) => v !== null).map(([k, v]) => `${k} ${formatMoney(v)}`)
  const text = named.join(', ')
  return p.principal === null ? `Principal not known${text ? `. ${text}` : ''}` : text
}

const figure = (label, value, partial) => (value === null ? `${label}: not known` : `${label}: ${formatMoney(value)}${partial ? ' known so far' : ''}`)

export function LoanSheet({ view, txs, links, subs, onEdit, onChanged, onClose }) {
  const styles = useMoneyStyles()
  const [step, setStep] = useState(null) // null | { pick, all } | { payment, isNew }
  const loan = view.loan

  const write = async (work) => {
    try {
      const result = await work()
      if (result && result.ok === false) return loanProblemText(result.reason)
      buzz()
      await onChanged()
      setStep(null)
    } catch (e) {
      console.error('Loan change failed', e)
      return 'That could not be saved.'
    }
    return null
  }
  const ask = (title, message, action, go) => Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: go },
  ])

  let body
  if (step && step.payment) {
    const p = step.payment
    body = (
      <Parts payment={p} saveLabel={step.isNew ? 'Link payment' : 'Save'} onBack={() => setStep(null)}
        onSave={(parts) => write(() => (step.isNew ? linkLoanPayment(loan.id, p.txId, parts) : updateLoanPayment(p.id, parts, p.amount)))}
        onUnlink={step.isNew ? null : () => write(() => unlinkLoanPayment(p.id))} />
    )
  } else if (step) {
    const suggested = suggestLoanPayments(loan, { txs, payments: links, subs })
    const shown = step.all ? linkablePayments(txs, links) : suggested
    body = (
      <>
        <Text style={styles.note}>{step.all ? 'Recent payments' : 'Suggested'}</Text>
        {shown.map(t => (
          <ListRow key={t.id} title={t.merchant} subtitle={formatDate(t.timestamp)} trailing={formatMoney(ownAmount(t))}
            accessibilityLabel={`${t.merchant}, ${formatMoney(ownAmount(t))}, ${formatDate(t.timestamp)}. Choose`}
            onPress={() => setStep({ isNew: true, payment: { txId: t.id, amount: ownAmount(t), merchant: t.merchant, at: t.timestamp, principal: null, interest: null, fee: null } })} />
        ))}
        {shown.length ? null : <Text style={styles.text}>No payments to show.</Text>}
        {step.all ? null : <Button title="Choose another payment" onPress={() => setStep({ pick: true, all: true })} style={styles.gap} />}
        <Button title="Back" variant="ghost" onPress={() => setStep(null)} />
      </>
    )
  } else {
    const details = [
      loan.borrowed !== null && loan.borrowed !== undefined ? `Borrowed ${formatMoney(loan.borrowed)}` : null,
      loan.emi_amount > 0 ? `EMI ${formatMoney(loan.emi_amount)}` : null,
      loan.due_day ? `Due on day ${loan.due_day}` : null,
      loan.end_date ? `Ends about ${formatDate(loan.end_date)}` : null,
    ].filter(Boolean).join(', ')
    body = (
      <>
        <Text style={styles.strong}>{view.owedText}</Text>
        {view.inCardDues ? <Text style={styles.note}>Already in {view.cardName} dues, so not counted again.</Text> : null}
        {details ? <Text style={styles.note}>{details}</Text> : null}
        {view.payments.length ? (
          <View style={styles.block}>
            <Text style={styles.text}>Linked payments: {formatMoney(view.paid)}</Text>
            <Text style={styles.note}>
              {figure('Principal', view.principalPaid, view.payments.some(p => !p.problem && p.principal === null))}. {figure('Interest', view.interestPaid, view.interestPartial)}. {figure('Fees', view.feesPaid)}
            </Text>
            {view.payments.map(p => (
              <ListRow key={p.id} title={`${p.merchant || 'Payment'}, ${formatDate(p.at)}`} subtitle={paymentLine(p)} trailing={formatMoney(p.amount)}
                accessibilityLabel={`${p.merchant}, ${formatMoney(p.amount)}, ${formatDate(p.at)}. ${paymentLine(p)}. Change or unlink`}
                onPress={() => setStep({ isNew: false, payment: p })} />
            ))}
          </View>
        ) : null}
        <Button title="Link a payment or early repayment" onPress={() => setStep({ pick: true, all: false })} style={styles.block} />
        <Button title="Edit or update statement figure" onPress={onEdit} style={styles.gap} />
        <Button title={view.closed ? 'Reopen loan' : 'Close loan'} onPress={() => write(() => setLoanClosed(loan.id, !view.closed))} style={styles.gap} />
        <Button title="Delete loan" variant="danger" style={styles.gap}
          onPress={() => ask('Delete loan?', 'The record and its links are removed. Your payments stay.', 'Delete', () => write(() => deleteLoan(loan.id)).then(onClose))} />
        <Button title="Done" variant="ghost" onPress={onClose} />
      </>
    )
  }

  return <Sheet visible onClose={onClose} title={view.lender}>{body}</Sheet>
}
