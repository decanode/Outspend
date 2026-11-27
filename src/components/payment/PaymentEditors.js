// The small editors of the payment screen: one thing each, saved on confirm.
// onSave(changes) takes EntryInput draft fields and returns an error text, or null once saved.
import React, { useEffect, useState } from 'react'
import { View, Text, Image } from 'react-native'
import { Sheet, Field, DateField, Chip, Button } from '../ui'
import { SegmentedControl } from '../kit'
import Keypad from '../Keypad'
import { SwitchLine } from '../KindSheet'
import { makeStyles } from '../../theme/ThemeContext'
import { col } from '../../data/util'
import { currencyInfo, getRegion, homeCurrency } from '../../regions'
import { pressKey, amountToInput, inputToAmount, displayAmount } from '../../services/EntryInput'
import { categoryAllowed } from '../../services/MoneyKind'
import { isCashMove } from '../../services/CashPocket'
import { categoryLabel } from '../../constants/categories'
import { draftFrom, sourceLabel } from '../../services/PaymentScreen'
import { earlierText } from '../../services/KindView'
import { toDateInput } from '../../utils/format'

export const amountFormat = (tx) => ({ decimal: getRegion().decimal, decimals: currencyInfo(tx.currency || homeCurrency()).decimals })

const DIRECTIONS = [{ value: 'DEBIT', label: 'Spent' }, { value: 'CREDIT', label: 'Received' }]

const useSave = (onSave) => {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (changes) => {
    if (busy) return
    setBusy(true)
    try {
      const problem = await onSave(changes)
      if (problem) { setError(problem); setBusy(false) }
    } catch (e) {
      console.error('Saving the change failed', e)
      setError('Could not save. Please try again.')
      setBusy(false)
    }
  }
  return { error, setError, busy, save }
}

const Footer = ({ state, onPress, onClose }) => {
  const styles = useStyles()
  return (
    <>
      {state.error ? <Text style={styles.error} accessibilityLiveRegion="assertive">{state.error}</Text> : null}
      <Button title="Save" variant="primary" onPress={onPress} disabled={state.busy} style={styles.gap} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </>
  )
}

/** The amount, with Spent or Received. cards: used only to name a card link that a change would remove. */
export function AmountEditor({ tx, cards, onSave, onClose }) {
  const styles = useStyles()
  const format = amountFormat(tx)
  const was = tx.type === 'DEBIT' ? 'DEBIT' : 'CREDIT'
  const [amount, setAmount] = useState(() => amountToInput(tx.amount, format))
  const [direction, setDirection] = useState(was)
  const state = useSave(onSave)
  const turned = direction !== was
  const shown = displayAmount(amount, { decimal: format.decimal, code: tx.currency || homeCurrency() })
  const nextRow = { ...tx, type: direction }
  const card = tx.card_id ? cards.find(c => c.id === tx.card_id) : null

  return (
    <Sheet visible onClose={onClose} title="Correct the amount">
      <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit accessibilityLiveRegion="polite"
        accessibilityLabel={`Amount ${shown}`}>{shown}</Text>
      {/* A cash withdrawal stays money taken out until "What was this?" says otherwise. */}
      {isCashMove(tx)
        ? <Text style={styles.hint}>This is a cash withdrawal. To change that, use &quot;What was this?&quot;.</Text>
        : <SegmentedControl options={DIRECTIONS} value={direction} onChange={setDirection} accessibilityLabel="Spent or received" />}
      {tx.type === 'REFUND' ? <Text style={styles.hint}>This is a refund. It stays one while it is Received. Spent turns it into a payment.</Text> : null}
      {turned && !categoryAllowed(nextRow, tx.category)
        ? <Text style={styles.warn}>The category {categoryLabel(tx.category)} will be removed.</Text> : null}
      {turned && direction === 'CREDIT' && card
        ? <Text style={styles.warn}>The link to the card {card.name} will be removed, so it leaves that card&apos;s dues.</Text> : null}
      <Keypad format={format} style={styles.gap} onPress={(key) => { setAmount(a => pressKey(a, key, format)); state.setError('') }} />
      <Footer state={state} onClose={onClose}
        onPress={() => (inputToAmount(amount, format.decimal) ? state.save({ amount, direction }) : state.setError('Enter an amount greater than 0.'))} />
    </Sheet>
  )
}

export function NameEditor({ tx, onSave, onClose }) {
  const [merchant, setMerchant] = useState(() => draftFrom(tx, amountFormat(tx)).merchant)
  const state = useSave(onSave)
  return (
    <Sheet visible onClose={onClose} title="Name">
      <Field label="Merchant / person" value={merchant} onChangeText={setMerchant} placeholder="e.g. shop or friend" autoFocus />
      <Footer state={state} onClose={onClose} onPress={() => state.save({ merchant })} />
    </Sheet>
  )
}

export function DateEditor({ tx, onSave, onClose }) {
  const styles = useStyles()
  const [date, setDate] = useState(() => toDateInput(tx.timestamp))
  const state = useSave(onSave)
  const preset = (daysAgo) => {
    const d = new Date()
    d.setDate(d.getDate() - daysAgo)
    setDate(toDateInput(d.getTime()))
  }
  return (
    <Sheet visible onClose={onClose} title="Date">
      <DateField label="Date" value={date} onChange={setDate} maximumDate={new Date()} style={styles.gap} />
      <View style={styles.wrap}>
        <Chip label="Today" onPress={() => preset(0)} />
        <Chip label="Yesterday" onPress={() => preset(1)} />
      </View>
      <Footer state={state} onClose={onClose} onPress={() => state.save({ date })} />
    </Sheet>
  )
}

/** Which saved account, cash or card. Tapping the chosen one again removes the link. */
export function SourceEditor({ tx, accounts, cards, onSave, onClose }) {
  const styles = useStyles()
  const [accountId, setAccountId] = useState(tx.account_id || null)
  const [cardId, setCardId] = useState(tx.card_id || null)
  const state = useSave(onSave)
  // A withdrawal cannot come out of the pocket it goes into. Money received goes to a card only if it is there already.
  const shownAccounts = accounts.filter(a => !(isCashMove(tx) && a.id === tx.to_account_id))
  const shownCards = cards.filter(c => tx.type === 'DEBIT' || c.id === tx.card_id)
  const none = !shownAccounts.length && !shownCards.length
  return (
    <Sheet visible onClose={onClose} title={sourceLabel(tx)}>
      <Text style={styles.hint}>
        {none ? 'No accounts or cards yet. Add one in Money.' : 'Choose one. Tap the chosen one again for none.'}
        {tx.last4 ? ` The message showed ••${tx.last4}.` : ''}
      </Text>
      <View style={styles.wrap}>
        {shownAccounts.map(a => (
          <Chip key={a.id} label={a.name} selected={accountId === a.id}
            onPress={() => { setAccountId(accountId === a.id ? null : a.id); setCardId(null) }} />
        ))}
        {shownCards.map(c => (
          <Chip key={c.id} label={c.name} selected={cardId === c.id}
            onPress={() => { setCardId(cardId === c.id ? null : c.id); setAccountId(null) }} />
        ))}
      </View>
      <Footer state={state} onClose={onClose} onPress={() => state.save({ accountId, cardId })} />
    </Sheet>
  )
}

export function NoteEditor({ tx, onSave, onClose }) {
  const styles = useStyles()
  const [notes, setNotes] = useState(tx.notes || '')
  const [tags, setTags] = useState(tx.tags || '')
  const state = useSave(onSave)
  return (
    <Sheet visible onClose={onClose} title="Note and tags">
      <Field label="Item / what you bought (optional)" value={notes} onChangeText={setNotes} placeholder="e.g. phone charger" />
      <Field label="Tags (optional, comma separated)" value={tags} onChangeText={setTags} placeholder="trip, work" autoCapitalize="none" style={styles.gap} />
      <Footer state={state} onClose={onClose} onPress={() => state.save({ notes, tags })} />
    </Sheet>
  )
}

export function ReceiptSheet({ uri, onView, onReplace, onClose }) {
  const styles = useStyles()
  return (
    <Sheet visible onClose={onClose} title="Receipt">
      <Image source={{ uri }} style={styles.thumb} accessibilityLabel="Receipt photo" />
      <Button title="View receipt" variant="primary" onPress={onView} style={styles.gap} />
      <Button title="Replace receipt" onPress={onReplace} style={styles.gap} />
      <Button title="Close" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

/** Opened only after "Yes, use for all". Earlier payments change only with the switch on as well. */
export function RememberSheet({ payee, what, loadPreview, copiesCategory, onSave, onClose }) {
  const styles = useStyles()
  const [past, setPast] = useState(false)
  const [found, setFound] = useState(null)
  const state = useSave(async () => { await onSave(past); return null })

  useEffect(() => {
    let alive = true
    loadPreview().then(next => { if (alive) setFound(next) }).catch(e => console.error('Could not check earlier payments', e))
    return () => { alive = false }
    // Checked once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const earlier = earlierText(found, copiesCategory)
  return (
    <Sheet visible onClose={onClose} title={`Use for all from ${payee}?`}>
      <Text style={styles.hint}>New payments from {payee} will use {what}. This cannot be undone here; you can change or delete the rule in Merchant rules.</Text>
      {earlier ? (
        <>
          <SwitchLine label="Also change earlier payments" value={past} onValueChange={setPast} />
          <Text style={styles.hint} accessibilityLiveRegion="polite">{earlier}</Text>
        </>
      ) : null}
      <Footer state={state} onClose={onClose} onPress={() => state.save({})} />
    </Sheet>
  )
}

/** Names of saved accounts and cards, for the row and its editor. */
export const useSources = () => {
  const [sources, setSources] = useState({ accounts: [], cards: [] })
  useEffect(() => {
    let alive = true
    Promise.all([col('accounts').query().fetch(), col('credit_cards').query().fetch()])
      .then(([accounts, cards]) => { if (alive) setSources({ accounts, cards }) })
      .catch(e => console.error('Could not load accounts and cards', e))
    return () => { alive = false }
  }, [])
  return sources
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  amount: { ...type.display, color: colors.ink, textAlign: 'center', fontVariant: ['tabular-nums'], marginBottom: spacing.md },
  hint: { ...type.body, color: colors.mute, marginVertical: spacing.sm },
  warn: { ...type.bodyBold, color: colors.alert, marginTop: spacing.sm },
  error: { ...type.bodyBold, color: colors.alert, marginTop: spacing.sm },
  gap: { marginTop: spacing.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  thumb: { width: 120, height: 160, borderRadius: radius.sm, alignSelf: 'center' },
}))
