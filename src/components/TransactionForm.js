import React, { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, TouchableOpacity, ScrollView, Modal, KeyboardAvoidingView, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, Chip, Field, DateField } from './ui'
import { SegmentedControl } from './kit'
import CategoryPicker, { FoodSubChips } from './CategoryPicker'
import useReduceMotion from './useReduceMotion'
import Keypad from './Keypad'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { categoryInfo, categoryLabel } from '../constants/categories'
import { categoryChartColor } from '../services/ActivityView'
import KindSheet, { KindRow } from './KindSheet'
import { KIND, effectiveKind, takesIncomeCategory, categoryAllowed } from '../services/MoneyKind'
import askRegularSalary from './askSalary'
import { useApp } from '../AppContext'
import { kindChoices, kindNow } from '../services/KindView'
import { currencyInfo, getRegion, homeCurrency } from '../regions'
import { col, toPlain } from '../data/util'
import { getCashPocket } from '../data/cash'
import { fetchLiveTransactions } from '../data/transactions'
import { getSettings } from '../services/Settings'
import { buzz } from '../services/Haptics'
import { safeToSpend, previewSpend } from '../services/SafeToSpend'
import { VoiceService, ON_DEVICE_UNAVAILABLE, VOICE_SUPPORTED } from '../services/VoiceService'
import { parseVoiceExpense } from '../services/VoiceParser'
import { UNKNOWN_VENDOR } from '../services/RuleEngine'
import {
  pressKey, amountToInput, inputToAmount, displayAmount, buildEntry, canPreview, previewLine, quickCategories,
} from '../services/EntryInput'
import { toDateInput } from '../utils/format'

const DIRECTIONS = [{ value: 'DEBIT', label: 'Spent' }, { value: 'CREDIT', label: 'Received' }]

const categoryIcon = (name) => `${categoryInfo(name).icon}-outline`

/**
 * Quick add for new entries (stored payments are edited on TransactionDetail). `initial` can pre-fill it.
 * onSave(values, meta) receives validated values; meta is { source: 'VOICE', raw_text } after voice entry.
 * cashChoices offers "cash" and "cash withdrawal": only for callers that save with data/entries.saveNewEntry.
 * voice shows the microphone. A voice result only fills the form; the user still has to save.
 */
export default function TransactionForm(props) {
  // Mounted only while open, so every open starts from fresh state.
  return props.visible ? <TransactionFormBody {...props} /> : null
}

function TransactionFormBody({ onClose, onSave, initial = {}, title, cashChoices = false, voice = false }) {
  const styles = useStyles()
  const { colors, isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const { bumpPrefs } = useApp()
  const reduceMotion = useReduceMotion()
  const code = initial.currency || homeCurrency()
  const format = { decimal: getRegion().decimal, decimals: currencyInfo(code).decimals }
  const isNew = !initial.id
  // Anything already filled in must be visible before saving.
  const prefilled = !isNew || !!(initial.timestamp || initial.merchant || initial.notes)

  const [openedAt] = useState(() => Date.now())
  const [mode, setMode] = useState('payment')
  const [amount, setAmount] = useState(() => amountToInput(initial.amount, format))
  const [merchant, setMerchant] = useState(initial.merchant && initial.merchant !== UNKNOWN_VENDOR ? initial.merchant : '')
  const [direction, setDirection] = useState(initial.type === 'CREDIT' || initial.type === 'REFUND' ? 'CREDIT' : 'DEBIT')
  const [category, setCategory] = useState(initial.category || null)
  const [sub, setSub] = useState(initial.category_sub || null)
  const [kind, setKind] = useState(null)
  const [rememberKind, setRememberKind] = useState(false)
  const [choosingKind, setChoosingKind] = useState(false)
  const [date, setDate] = useState(() => toDateInput(initial.timestamp || Date.now()))
  const [notes, setNotes] = useState(initial.notes || '')
  const [tags, setTags] = useState(initial.tags || '')
  const [accountId, setAccountId] = useState(initial.account_id || null)
  const [cardId, setCardId] = useState(initial.card_id || null)
  const [cash, setCash] = useState(false)
  const [expanded, setExpanded] = useState(prefilled)
  const [pad, setPad] = useState(() => !prefilled || !initial.amount)
  const [picking, setPicking] = useState(false)
  const [data, setData] = useState({ accounts: [], cards: [], pocketId: null, history: [], safe: null })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState(null) // the utterance that filled the form
  const speech = useRef(null)

  useEffect(() => {
    let alive = true
    const all = (name) => col(name).query().fetch()
    const load = async () => {
      const [accounts, cards, pocket, history, budgets, goals, subscriptions, settings] = await Promise.all([
        all('accounts'), all('credit_cards'), getCashPocket(), fetchLiveTransactions(),
        all('budgets'), all('goals'), all('subscriptions'), getSettings(),
      ])
      if (!alive) return
      const safe = safeToSpend({
        txs: history, budgets: budgets.map(toPlain), goals: goals.map(toPlain), subscriptions: subscriptions.map(toPlain),
        salarySource: settings.salarySource, now: Date.now(),
      })
      setData({ accounts, cards, pocketId: pocket ? pocket.id : null, history, safe })
    }
    load().catch(e => console.error('Could not load the add form', e))
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!voice) return undefined
    const service = new VoiceService({
      onResult: (text) => {
        const region = getRegion()
        const spoken = parseVoiceExpense(text)
        const typedAmount = amountToInput(spoken.amount, { decimal: region.decimal, decimals: currencyInfo(homeCurrency()).decimals })
        setHeard(text)
        setMode('payment')
        if (typedAmount) setAmount(typedAmount)
        if (spoken.merchant) setMerchant(spoken.merchant)
        if (spoken.note) setNotes(spoken.note)
        setDirection(spoken.type)
        if (spoken.type === 'CREDIT') setCardId(null)
        setExpanded(true)
        setPad(!typedAmount)
        setError('')
      },
      onEnd: () => setListening(false),
      onError: (reason) => {
        setListening(false)
        if (reason === 'not-allowed') Alert.alert('Microphone needed', 'Allow microphone access to log expenses by voice.')
        else if (reason === ON_DEVICE_UNAVAILABLE) {
          Alert.alert('Voice is not available', 'This phone cannot turn speech into text on the device for your language. Your voice is never sent online, so please type the expense instead.',
            [{ text: 'Cancel', style: 'cancel' }, { text: 'Type instead', onPress: () => setPad(true) }])
        } else if (reason !== 'aborted' && reason !== 'no-speech') Alert.alert('Voice input failed', `Please try again (${reason}).`)
      },
    })
    speech.current = service
    return () => service.destroy()
  }, [voice])

  const toggleVoice = async () => {
    if (listening) return speech.current.stop()
    setListening(true)
    const started = await speech.current.start()
    if (!started) setListening(false)
  }

  const withdrawal = mode === 'withdrawal'
  const spent = direction === 'DEBIT'
  const typed = inputToAmount(amount, format.decimal)
  const shown = displayAmount(amount, { decimal: format.decimal, code })

  const preview = data.safe && canPreview({ initial, mode, direction, date, now: openedAt })
    ? previewLine(data.safe, previewSpend(data.safe, typed), typed)
    : null

  // What the entry will count as decides which side's categories are offered (N15).
  const rowFor = (nextDirection, nextKind) => ({
    type: nextDirection === 'CREDIT' && initial.type === 'REFUND' ? 'REFUND' : nextDirection,
    raw_text: initial.raw_text, transfer: initial.transfer, kind: nextKind || (initial.id ? initial.kind : null),
  })
  const forIncome = takesIncomeCategory(rowFor(direction, kind))
  const keepFitting = (row) => { if (category && !categoryAllowed(row, category)) { setCategory(null); setSub(null) } }

  // The typed amount is left out on purpose, so the choices do not jump while typing it.
  const picks = useMemo(
    () => quickCategories(
      { id: initial.id, type: forIncome ? 'CREDIT' : 'DEBIT', merchant, raw_text: heard || initial.raw_text, payment_mode: cash ? 'CASH' : initial.payment_mode },
      data.history, openedAt, category),
    [initial.id, initial.raw_text, initial.payment_mode, forIncome, merchant, heard, cash, data.history, openedAt, category]
  )

  // With cash choices, the pocket is offered as "cash" so it is recorded as a cash payment.
  const accounts = data.accounts.filter(a => (withdrawal ? a.type !== 'CASH' : !(cashChoices && a.id === data.pocketId)))
  const cards = data.cards.filter(c => withdrawal || spent || c.id === cardId)

  // Cash taken out has its own mode here ("Cash withdrawal"), so it is not offered twice.
  const draftRow = { type: direction, raw_text: initial.raw_text }
  const choices = kindChoices(draftRow).filter(c => c.kind !== KIND.CASH)
  const chosenKind = choices.find(c => c.kind === kind) || null

  const chooseDirection = (next) => {
    setDirection(next)
    setKind(null)
    setRememberKind(false)
    keepFitting(rowFor(next, null))
    if (next === 'CREDIT') setCardId(null)
  }
  const chooseCash = () => { setCash(!cash); setAccountId(null); setCardId(null) }
  const chooseAccount = (id) => { setAccountId(accountId === id ? null : id); setCardId(null); setCash(false) }
  const chooseCard = (id) => { setCardId(cardId === id ? null : id); setAccountId(null); setCash(false) }

  const switchMode = (next) => {
    setMode(next)
    setAccountId(null)
    setCardId(null)
    setCash(false)
    setPad(true)
    setError('')
  }

  const toggleFields = () => {
    setExpanded(!expanded)
    setPad(expanded)
  }

  const setPreset = (daysAgo) => {
    const d = new Date()
    d.setDate(d.getDate() - daysAgo)
    setDate(toDateInput(d.getTime()))
  }

  const press = (key) => {
    setAmount(current => pressKey(current, key, format))
    setError('')
  }

  const submit = async () => {
    if (saving) return
    const { values, error: problem } = buildEntry(
      { mode, direction, amount, merchant, category, sub, kind, rememberKind, date, notes, tags, accountId, cardId, cash },
      initial, { now: Date.now(), ...format })
    if (problem) return setError(problem)
    if (listening) speech.current.stop()
    setError('')
    setSaving(true)
    try {
      await onSave(values, heard && !withdrawal ? { source: 'VOICE', raw_text: heard } : {})
      buzz()
      if (values.category && values.category !== initial.category) {
        askRegularSalary({ ...values, currency: initial.currency }, values.category, bumpPrefs)
      }
    } catch (e) {
      console.error('Saving the entry failed', e)
      setError('Could not save. Please try again.')
      setSaving(false)
    }
  }

  const heading = withdrawal ? 'Cash withdrawal' : title

  const dateFields = (
    <View>
      <DateField label="Date" value={date} onChange={setDate} maximumDate={new Date()} style={styles.dateField} />
      <View style={styles.wrap}>
        <Chip label="Today" onPress={() => setPreset(0)} />
        <Chip label="Yesterday" onPress={() => setPreset(1)} />
      </View>
    </View>
  )

  const sourceFields = accounts.length > 0 || cards.length > 0 ? (
    <View>
      <Text style={styles.label}>{withdrawal ? 'Taken from (optional)' : spent ? 'Paid from' : 'Received in'}</Text>
      <View style={styles.wrap}>
        {accounts.map(a => <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => chooseAccount(a.id)} />)}
        {cards.map(c => <Chip key={c.id} label={c.name} selected={cardId === c.id} onPress={() => chooseCard(c.id)} />)}
      </View>
    </View>
  ) : null

  const textField = (label, value, onChangeText, placeholder, props) => (
    <Field label={label} value={value} onChangeText={onChangeText} placeholder={placeholder} onFocus={() => setPad(false)} {...props} />
  )

  return (
    <Modal visible onRequestClose={onClose} animationType={reduceMotion ? 'none' : 'slide'} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top + 8 }]} behavior="padding">
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.header}>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close-outline" size={26} color={colors.ink} />
          </TouchableOpacity>
          {withdrawal
            ? <View style={styles.flex} />
            : <SegmentedControl options={DIRECTIONS} value={direction} onChange={chooseDirection} accessibilityLabel="Spent or received" style={styles.flex} />}
          <View style={styles.spacer} />
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          {heading ? <Text style={styles.heading} accessibilityRole="header">{heading}</Text> : null}
          {heard && !withdrawal ? <Text style={styles.note} accessibilityLiveRegion="polite">Heard: “{heard}”. Check it, then save.</Text> : null}

          <TouchableOpacity onPress={() => setPad(true)} accessibilityRole="button" accessibilityLiveRegion="polite"
            accessibilityLabel={`Amount ${shown}`} accessibilityHint="Opens the number pad">
            <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>{shown}</Text>
            {!pad ? <Text style={styles.note}>Tap the amount to change it</Text> : null}
          </TouchableOpacity>
          {preview ? <Text style={[styles.preview, preview.tone === 'alert' && styles.alert]}>{preview.text}</Text> : null}

          {withdrawal ? (
            <>
              <Text style={styles.note}>This moves money into your cash pocket. It is not spending.</Text>
              {sourceFields}
              {dateFields}
              <Button title="Back to a payment" variant="ghost" onPress={() => switchMode('payment')} />
            </>
          ) : (
            <>
              <View style={styles.picks}>
                {picks.map(name => {
                  const selected = category === name
                  return (
                    <TouchableOpacity key={name} style={[styles.pick, selected && styles.pickSelected]} onPress={() => { setCategory(selected ? null : name); setSub(null) }}
                      accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Category ${categoryLabel(name)}`}>
                      <Ionicons name={categoryIcon(name)} size={20} color={selected ? colors.onPrimary : categoryChartColor(name, colors.chart)} />
                      <Text style={[styles.pickText, selected && styles.pickTextSelected]}>{categoryLabel(name)}</Text>
                    </TouchableOpacity>
                  )
                })}
                <TouchableOpacity style={styles.pick} onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel="More categories">
                  <Ionicons name="grid-outline" size={20} color={colors.ink} />
                  <Text style={styles.pickText}>More</Text>
                </TouchableOpacity>
              </View>

              <FoodSubChips category={category} sub={sub} onChange={setSub} />
              {isNew ? <KindRow value={chosenKind ? chosenKind.label : kindNow(draftRow)} onPress={() => setChoosingKind(true)} /> : null}

              {cashChoices ? (
                <View style={styles.wrap}>
                  <Chip label={spent ? 'Paid in cash' : 'Received in cash'} selected={cash} onPress={chooseCash} />
                  {spent ? <Chip label="Cash withdrawal" onPress={() => switchMode('withdrawal')} /> : null}
                </View>
              ) : null}

              <TouchableOpacity style={styles.more} onPress={toggleFields} accessibilityRole="button" accessibilityState={{ expanded }}>
                <Text style={styles.moreText}>{expanded ? 'Fewer details' : 'Add name, date, account or tags'}</Text>
                <Ionicons name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'} size={18} color={colors.ink} />
              </TouchableOpacity>

              {expanded ? (
                <View style={styles.group}>
                  {textField('Merchant / person', merchant, setMerchant, 'e.g. shop or friend')}
                  {dateFields}
                  {sourceFields}
                  {textField('Tags (optional, comma separated)', tags, setTags, 'trip, work', { autoCapitalize: 'none' })}
                  {textField('Item / what you bought (optional)', notes, setNotes, 'e.g. phone charger')}
                </View>
              ) : null}
            </>
          )}

          {pad ? <Keypad format={format} onPress={press} style={styles.keypad} /> : null}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          {error ? <Text style={[styles.note, styles.alert]} accessibilityLiveRegion="assertive">{error}</Text> : null}
          {listening ? <Text style={styles.note} accessibilityLiveRegion="polite">Listening… say e.g. “spent 250 on coffee at Starbucks”</Text> : null}
          <View style={styles.actions}>
            {voice && VOICE_SUPPORTED ? (
              <TouchableOpacity style={styles.mic} onPress={toggleVoice} accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Add by voice'}>
                <Ionicons name={listening ? 'stop-outline' : 'mic-outline'} size={26} color={colors.onGold} />
              </TouchableOpacity>
            ) : null}
            <Button title={typed ? `Save ${shown}` : 'Save'} onPress={submit} disabled={saving} style={styles.save} />
          </View>
        </View>

        <CategoryPicker visible={picking} onClose={() => setPicking(false)} offerApplyAll={false} current={category} currentSub={sub} income={forIncome}
          onSelect={(name, _all, nextSub) => { setCategory(name); setSub(nextSub); setPicking(false) }} />
        {choosingKind ? (
          <KindSheet choices={choices} current={kind || effectiveKind(draftRow)} initialRemember={rememberKind}
            // Only callers that save with data/entries.saveNewEntry can remember a payee.
            payee={cashChoices && merchant.trim() ? merchant.trim() : null} canReset={!!kind} onClose={() => setChoosingKind(false)}
            onSave={(next, { remember }) => {
              const chosen = next && (remember || next !== effectiveKind(draftRow)) ? next : null
              setKind(chosen)
              keepFitting(rowFor(direction, chosen))
              setRememberKind(remember)
              setChoosingKind(false)
            }} />
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  close: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  spacer: { width: 48 },
  content: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, gap: spacing.md },
  heading: { ...type.title, color: colors.ink, textAlign: 'center' },
  note: { ...type.caption, color: colors.mute, textAlign: 'center' },
  amount: { ...type.hero, color: colors.ink, textAlign: 'center', fontVariant: ['tabular-nums'] },
  preview: { ...type.bodyBold, color: colors.good, textAlign: 'center' },
  alert: { color: colors.alert },
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pick: { flexGrow: 1, minWidth: 96, minHeight: 64, borderRadius: radius.lg, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, padding: spacing.sm },
  pickSelected: { backgroundColor: colors.primary },
  pickText: { ...type.caption, color: colors.ink, textAlign: 'center' },
  pickTextSelected: { fontFamily: type.bodyBold.fontFamily, color: colors.onPrimary },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.xs },
  more: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  moreText: { ...type.bodyBold, color: colors.ink, textAlign: 'center', flexShrink: 1 },
  group: { gap: spacing.md },
  dateField: { marginBottom: spacing.xs },
  label: { ...type.caption, color: colors.mute },
  keypad: { flexGrow: 1, alignContent: 'flex-end' },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  mic: { width: 60, height: 60, borderRadius: radius.xl, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  save: { flex: 1, minHeight: 60, borderRadius: radius.xl },
}))
