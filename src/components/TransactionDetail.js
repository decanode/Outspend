// One payment on one screen (DESIGN.md N14): every fact is a row that opens its own small editor.
// A confirmed change saves at once and offers Undo.
import React, { useEffect, useState } from 'react'
import { View, Text, Image, Modal, Alert, TouchableOpacity, ScrollView } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import withObservables from '@nozbe/with-observables'
import { Q } from '@nozbe/watermelondb'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from './ui'
import KindSheet, { SuggestionCard } from './KindSheet'
import CategoryPicker from './CategoryPicker'
import SplitSheet from './SplitSheet'
import ProfitSheet from './ProfitSheet'
import askRegularSalary from './askSalary'
import useReduceMotion from './useReduceMotion'
import NotMyMoney from './pass/NotMyMoney'
import RecordPage from './pass/RecordPage'
import { PaymentRow, SavedBar } from './payment/PaymentParts'
import {
  AmountEditor, NameEditor, DateEditor, SourceEditor, NoteEditor, ReceiptSheet, RememberSheet, useSources, amountFormat,
} from './payment/PaymentEditors'
import CameraVault from '../screens/CameraVault'
import { useApp } from '../AppContext'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { col, toPlain } from '../data/util'
import { setKind, setPayeeUsual, previewPayeeUsual } from '../data/kinds'
import { applyReview } from '../data/review'
import { updateTransaction, attachReceipt } from '../data/transactions'
import { fetchRules } from '../data/rules'
import { fetchSplitsFor } from '../data/splits'
import { fetchPass } from '../data/pass'
import { savePaymentPatch, trackEdit, undoEdit } from '../data/paymentEdits'
import { afterChange } from '../services/PostChange'
import RepeatSheet from './payment/RepeatSheet'
import { fetchSubscriptions, trackRecurring, setPlanGroup } from '../data/subscriptions'
import { paymentPlan, GROUP_CHOICES } from '../services/RecurringView'
import { peekSettings } from '../services/Settings'
import { initNotifications, scheduleSubscriptionReminder } from '../services/NotificationService'
import { buzz } from '../services/Haptics'
import { suggestionFor } from '../services/MerchantSuggest'
import { suggestPattern, UNKNOWN_VENDOR } from '../services/RuleEngine'
import { KIND, isPassRow, effectiveKind, canHaveGain, gainOf, countedAmount, roundMoney } from '../services/MoneyKind'
import { amountLook } from '../services/ActivityView'
import { kindChoices, kindNow, kindLabel, canRememberKind, categoryWithSub, changeText, gainText, PASS_ROW_NOTE } from '../services/KindView'
import { linkProblem } from '../services/PassThrough'
import { rolesFor, recordIdsFor, EDIT_LINKED_NOTE, DELETE_LINKED_NOTE } from '../services/PassView'
import { editPatch, editErrorText, rowsFor, hasShare, sourceLabel, sourceValue, howPaid, transferNote, owedText } from '../services/PaymentScreen'
import { formatMoney } from '../services/Analytics'
import { subOf } from '../constants/categories'
import { homeCurrency } from '../regions'
import { formatDateTime, SOURCE_LABELS } from '../utils/format'

const changed = () => afterChange().catch(() => {})

const RoundButton = ({ icon, label, color, onPress }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <TouchableOpacity style={styles.round} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={22} color={color || colors.ink} />
    </TouchableOpacity>
  )
}

const Screen = ({ onClose, note, onDelete, footer, children, overlays }) => {
  const styles = useStyles()
  const { colors, isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()
  return (
    <Modal visible onRequestClose={onClose} animationType={reduceMotion ? 'none' : 'slide'} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.header}>
          <RoundButton icon="chevron-back" label="Back" onPress={onClose} />
          <Text style={styles.headerNote}>{note}</Text>
          {onDelete ? <RoundButton icon="trash-outline" label="Delete payment" color={colors.alert} onPress={onDelete} /> : <View style={styles.round} />}
        </View>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: footer ? 16 : insets.bottom + 16 }]}>{children}</ScrollView>
        {footer ? <View style={{ paddingBottom: insets.bottom + 12 }}>{footer}</View> : null}
        {overlays}
      </View>
    </Modal>
  )
}

function TransactionDetail({ transaction: tx, onClose, onDelete }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { bumpPrefs } = useApp()
  const { accounts, cards } = useSources()
  const [editor, setEditor] = useState(null) // which one small editor is open
  const [bar, setBar] = useState(null) // { message, undo, offer }
  const [remembering, setRemembering] = useState(null)
  const [showMessage, setShowMessage] = useState(false)
  const [context, setContext] = useState({ rules: null, linked: null, splits: [] })
  const [openRecord, setOpenRecord] = useState(null)
  const [passRecords, setPassRecords] = useState([])
  const [passTick, setPassTick] = useState(0)
  const [subs, setSubs] = useState([])
  const [subsTick, setSubsTick] = useState(0)

  useEffect(() => {
    let alive = true
    fetchSubscriptions()
      .then(rows => { if (alive) setSubs(rows.map(toPlain)) })
      .catch(e => console.error('Could not load tracked subscriptions', e))
    return () => { alive = false }
  }, [tx.id, subsTick])

  useEffect(() => {
    let alive = true
    fetchPass().then(({ summaries }) => {
      if (!alive) return
      const ids = recordIdsFor(toPlain(tx), summaries)
      setPassRecords(summaries.filter(s => ids.includes(s.id))
        .map(s => ({ id: s.id, title: s.record.title, owed: owedText(s) })))
    }).catch(e => console.error('Could not load passing-through records', e))
    return () => { alive = false }
  }, [tx, tx.updated_at, tx.pass_amount, passTick])

  useEffect(() => {
    let alive = true
    const load = async () => {
      const [rules, found, splits] = await Promise.all([
        fetchRules(),
        tx.linked_transaction_id ? col('transactions').query(Q.where('id', tx.linked_transaction_id)).fetch() : [],
        fetchSplitsFor(tx.id),
      ])
      if (alive) setContext({ rules, linked: found[0] || null, splits: splits.map(toPlain) })
    }
    load().catch(e => console.error('Could not load payment details', e))
    return () => { alive = false }
  }, [tx.id, tx.updated_at, tx.linked_transaction_id])

  const passRow = isPassRow(tx)
  const plain = toPlain(tx)
  const { sign, gain } = amountLook(plain)
  const money = `${sign}${formatMoney(tx.amount, tx.currency)}`
  const close = () => setEditor(null)

  /** Save one change, then offer Undo when it can really be taken back. Returns what `write` returned. */
  const commit = async (message, write, offer = null) => {
    const { result, undo } = await trackEdit(tx, () => write(tx), changed)
    if (result === false || (result && result.ok === false)) return result
    buzz()
    setBar({ message, undo, offer })
    return result
  }

  const runUndo = async () => {
    const { undo } = bar
    setBar(null)
    try {
      const result = await undoEdit(undo)
      if (result.ok) await changed()
      setBar({ message: result.ok ? 'Undone.' : 'This changed again, so it was left as it is.' })
    } catch (e) {
      console.error('Undo failed', e)
      Alert.alert('Could not undo', 'Please try again.')
    }
  }

  const saveField = (field, message) => async (changes) => {
    const { patch, error } = editPatch(toPlain(tx), field, changes, { now: Date.now(), ...amountFormat(tx) })
    if (error) return error
    if (!Object.keys(patch).length) { close(); return null }
    const result = await commit(message, (model) => savePaymentPatch(model, patch))
    if (result && result.ok === false) return editErrorText(result, tx.currency)
    close()
    return null
  }

  const payee = suggestPattern(tx) && tx.merchant && tx.merchant !== UNKNOWN_VENDOR ? tx.merchant : null

  const chooseCategory = async (category, _all, sub) => {
    close()
    const fields = { category, sub: subOf(category, sub) }
    await commit('Category saved.', (model) => updateTransaction(model, { category, category_sub: fields.sub }),
      payee ? { fields, what: `the category ${categoryWithSub(category, fields.sub)}`, previewKind: null, copies: true } : null)
    askRegularSalary(tx, category, bumpPrefs)
  }

  const chooseKind = async (kind) => {
    close()
    // A saved rule also carries the category, so later payments to this payee keep it.
    const offer = payee && kind && canRememberKind(kind)
      ? { fields: { kind, category: tx.category || undefined, sub: tx.category_sub }, what: `"${kindLabel(kind)}"`, previewKind: kind, copies: !!tx.category }
      : null
    const result = await commit('Saved what this was.', (model) => setKind(model, kind), offer)
    if (result && result.ok === false) Alert.alert('That cannot be chosen', 'This payment cannot count as that.')
  }

  const remember = async (applyToPast) => {
    const { fields } = remembering
    const result = await setPayeeUsual(tx, { ...fields, remember: true, applyToPast })
    await changed()
    setRemembering(null)
    if (!result.ok) return Alert.alert('Not saved', 'This cannot be saved for this payee.')
    const count = result.updated ? ` ${result.updated} payment${result.updated === 1 ? '' : 's'} updated.` : ''
    // A saved rule cannot be taken back from here, so there is no Undo.
    setBar({ message: `Saved for ${payee}.${count}` })
  }

  // Changing or deleting a linked payment also changes its record, so say so first.
  const warnIfLinked = (message, action, go) => {
    if (!(tx.pass_amount > 0)) return go()
    Alert.alert('This payment is passing through', message, [{ text: 'Cancel', style: 'cancel' }, { text: action, onPress: go }])
  }

  const records = passRecords.map(r => (
    <View key={r.id} style={styles.card}>
      <Text style={styles.cardText}>{r.owed}</Text>
      <Button title={`Open record: ${r.title}`} variant="secondary" onPress={() => setOpenRecord(r.id)} />
    </View>
  ))

  const recordPage = openRecord ? (
    <RecordPage recordId={openRecord} onClose={() => {
      setOpenRecord(null)
      // The record page may have removed an app-made row, so leave its screen too.
      if (passRow) onClose()
      else setPassTick(t => t + 1)
    }} />
  ) : null

  if (passRow) {
    return (
      <Screen onClose={onClose} note="Locked entry" overlays={recordPage}>
        <Text style={styles.title} accessibilityRole="header">{tx.merchant}</Text>
        <Text style={[styles.amount, gain && styles.income]}>{money}</Text>
        <Text style={styles.sub}>{formatDateTime(tx.timestamp)}</Text>
        <Text style={styles.sub}>Source: {SOURCE_LABELS[tx.source] || tx.source}</Text>
        <Text style={styles.notice}>{PASS_ROW_NOTE}</Text>
        {records}
      </Screen>
    )
  }

  const rows = rowsFor(plain, context.linked)
  const suggestion = context.rules ? suggestionFor(plain, { rules: context.rules }) : null
  const [paidLine, sourceLine] = howPaid(plain)
  const note = transferNote(plain)
  const kind = effectiveKind(plain, context.linked)
  const owing = context.splits.filter(s => !s.is_settled).map(s => s.person)
  const splitValue = hasShare(tx)
    ? `Your share ${formatMoney(tx.my_share, tx.currency)}${owing.length ? `, owed by ${owing.join(', ')}` : ''}` : null
  const noteValue = [tx.notes, tx.tags ? tx.tags.split(',').map(t => `#${t}`).join(' ') : null].filter(Boolean).join(', ')
  const name = tx.merchant && tx.merchant !== UNKNOWN_VENDOR ? tx.merchant : null
  const canNotMine = !tx.is_deleted && !linkProblem(plain, rolesFor(tx.type)[0])
  const plan = paymentPlan(plain, subs, peekSettings().planGroups)
  const planValue = plan?.tracked ? `${GROUP_CHOICES[plan.tracked.group]}, ${plan.tracked.sub.cancelled_at ? 'cancelled' : 'tracked'}` : null

  const track = async (item) => {
    try {
      const { sub, created } = await trackRecurring(item)
      if (created && await initNotifications()) await scheduleSubscriptionReminder(sub)
      buzz()
      setBar({ message: created ? 'Tracked. See Every month in Money.' : 'This is already tracked.' })
    } catch (e) {
      console.error('Could not track the payment', e)
      Alert.alert('Something went wrong', 'It may not have been saved. Check Every month in Money.')
    }
    close()
    setSubsTick(t => t + 1)
  }
  const moveGroup = async (id, group) => {
    await setPlanGroup(id, group).catch(e => console.error('Could not change the group', e))
    setSubsTick(t => t + 1)
  }
  const source = sourceValue(plain, accounts, cards)
  const messageTitle = tx.source === 'VOICE' ? 'What you said' : tx.source === 'NOTIFICATION' || tx.source === 'VERIFIED_NOTIFICATION' ? 'Payment notification' : 'Bank message'

  const overlays = (
    <>
      {editor === 'amount' ? <AmountEditor tx={plain} cards={cards} onClose={close} onSave={saveField('amount', 'Amount saved.')} /> : null}
      {editor === 'name' ? <NameEditor tx={plain} onClose={close} onSave={saveField('name', 'Name saved.')} /> : null}
      {editor === 'date' ? <DateEditor tx={plain} onClose={close} onSave={saveField('date', 'Date saved.')} /> : null}
      {editor === 'source' ? <SourceEditor tx={plain} accounts={accounts} cards={cards} onClose={close} onSave={saveField('source', 'Saved.')} /> : null}
      {editor === 'note' ? <NoteEditor tx={plain} onClose={close} onSave={saveField('note', 'Note and tags saved.')} /> : null}
      {editor === 'kind' ? (
        <KindSheet choices={kindChoices(plain)} current={kind} payee={null} canReset={tx.kind_source === 'USER'}
          onSave={chooseKind} onClose={close} onNotMine={canNotMine ? () => setEditor('notMine') : undefined}
          note={tx.pass_amount > 0 ? `${formatMoney(tx.pass_amount, tx.currency)} of this is passing through, so it cannot become a cash withdrawal.` : null} />
      ) : null}
      {editor === 'notMine' ? (
        <NotMyMoney tx={plain} onClose={close} onDone={(id) => { setBar(null); setPassTick(t => t + 1); setOpenRecord(id) }} />
      ) : null}
      <CategoryPicker visible={editor === 'category'} onClose={close} onSelect={chooseCategory} tx={tx} offerApplyAll={false}
        current={tx.category} currentSub={tx.category_sub} merchant={tx.merchant} />
      {editor === 'split' ? <SplitSheet transaction={tx} onClose={close} commit={commit} /> : null}
      {editor === 'profit' ? <ProfitSheet tx={plain} onClose={close} commit={commit} /> : null}
      {editor === 'repeat' && plan ? (
        <RepeatSheet tx={plain} tracked={plan.tracked} others={plan.others} onTrack={track} onGroup={moveGroup} onClose={close} />
      ) : null}
      {editor === 'receipt' ? (
        <ReceiptSheet uri={tx.receipt_path} onClose={close} onView={() => setEditor('fullReceipt')} onReplace={() => setEditor('camera')} />
      ) : null}
      {remembering ? (
        <RememberSheet payee={payee} what={remembering.what} copiesCategory={remembering.copies}
          loadPreview={() => previewPayeeUsual(tx, remembering.previewKind)} onSave={remember} onClose={() => setRemembering(null)} />
      ) : null}
      <Modal visible={editor === 'camera'} animationType="slide" onRequestClose={close}>
        <CameraVault onClose={close} onImageCaptured={(path) => commit('Receipt saved.', (model) => attachReceipt(model, path))} />
      </Modal>
      <Modal visible={editor === 'fullReceipt'} onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
        <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <Image source={{ uri: tx.receipt_path }} style={styles.fullImage} resizeMode="contain" accessibilityLabel="Receipt photo" />
          <Button title="Close" onPress={close} style={styles.fullClose} />
        </View>
      </Modal>
      {recordPage}
    </>
  )

  const footer = bar ? (
    <SavedBar message={bar.offer ? `${bar.message} Use it for all from ${payee}?` : bar.message}
      onUndo={bar.undo ? runUndo : undefined} onDismiss={() => setBar(null)}
      useForAllLabel={`Yes, use for all from ${payee}`}
      onUseForAll={bar.offer ? () => { setRemembering(bar.offer); setBar(null) } : undefined} />
  ) : null

  return (
    <Screen onClose={onClose} note="Changes save as you make them" footer={footer} overlays={overlays}
      onDelete={() => warnIfLinked(DELETE_LINKED_NOTE, 'Delete', () => { onDelete(tx); onClose() })}>
      <TouchableOpacity style={styles.amountButton} onPress={() => warnIfLinked(EDIT_LINKED_NOTE, 'Edit', () => setEditor('amount'))}
        accessibilityRole="button" accessibilityLabel={`Amount ${money}. Change the amount, or spent or received`}>
        <Text style={[styles.amount, gain && styles.income]} numberOfLines={1} adjustsFontSizeToFit>{money}</Text>
      </TouchableOpacity>
      <Text style={styles.sub}>{paidLine}</Text>
      {sourceLine ? <Text style={styles.sub}>{sourceLine}</Text> : null}
      <Text style={styles.sub}>Tap the amount to correct it</Text>
      {tx.currency && tx.currency !== homeCurrency()
        ? <Text style={styles.notice}>In {tx.currency}: not counted in your {homeCurrency()} totals.</Text> : null}
      {note ? <Text style={styles.notice}>{note}</Text> : null}
      {tx.pass_amount > 0 ? <Text style={styles.notice}>{formatMoney(tx.pass_amount, tx.currency)} of this is passing through.</Text> : null}
      {records}
      {suggestion ? (
        <SuggestionCard text={changeText(suggestion)}
          onAccept={() => commit('Suggestion used.', () => applyReview([{ id: tx.id, ...suggestion }]))} />
      ) : null}

      <View style={styles.rows}>
        <PaymentRow icon="create-outline" label="Name" value={name} onPress={() => setEditor('name')} />
        <PaymentRow icon="help-outline" label="What was this?" value={kindNow(tx, context.linked)} onPress={() => setEditor('kind')} />
        {rows.category ? (
          <PaymentRow icon="pricetag-outline" label="Category" value={categoryWithSub(tx.category, tx.category_sub)} empty="Choose"
            onPress={() => setEditor('category')} />
        ) : null}
        {kind === KIND.INVEST && canHaveGain(plain) ? (
          <PaymentRow icon="trending-up-outline" label="Profit in this money" empty="None. Add any gain, so it counts as income"
            value={gainOf(plain) > 0 ? gainText(gainOf(plain), roundMoney(countedAmount(plain) - gainOf(plain))) : null}
            onPress={() => setEditor('profit')} />
        ) : null}
        <PaymentRow icon="wallet-outline" label={sourceLabel(plain)} value={source} onPress={() => setEditor('source')} />
        <PaymentRow icon="calendar-outline" label="Date" value={formatDateTime(tx.timestamp)} onPress={() => setEditor('date')} />
        {rows.split ? (
          <PaymentRow icon="people-outline" label="Split" value={splitValue} empty="Add people" onPress={() => setEditor('split')} />
        ) : null}
        {plan ? (
          <PaymentRow icon="repeat-outline" label="EMI or subscription" value={planValue} empty="Mark as repeating"
            onPress={() => setEditor('repeat')} />
        ) : null}
        <PaymentRow icon="document-text-outline" label="Note and tags" value={noteValue} onPress={() => setEditor('note')} />
        <PaymentRow icon="camera-outline" label="Receipt" value={tx.receipt_path ? 'Photo added' : null} empty="Add photo"
          onPress={() => setEditor(tx.receipt_path ? 'receipt' : 'camera')} />
      </View>

      {tx.raw_text ? (
        <View style={styles.card}>
          <TouchableOpacity style={styles.messageHead} onPress={() => setShowMessage(!showMessage)} accessibilityRole="button"
            accessibilityState={{ expanded: showMessage }} accessibilityLabel={`${messageTitle}. ${showMessage ? 'Hide' : 'Show'}`}>
            <Text style={styles.messageTitle}>{messageTitle}</Text>
            <Text style={[styles.messageTitle, { color: colors.primary }]}>{showMessage ? 'Hide' : 'Show'}</Text>
          </TouchableOpacity>
          {showMessage ? <Text style={styles.cardText} selectable>{tx.raw_text}</Text> : null}
        </View>
      ) : null}
    </Screen>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
  round: { width: 48, height: 48, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.soft },
  headerNote: { ...type.caption, color: colors.mute, textAlign: 'center', flex: 1 },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm },
  title: { ...type.title, color: colors.ink, textAlign: 'center' },
  amountButton: { minHeight: 60, justifyContent: 'center' },
  amount: { ...type.display, color: colors.ink, textAlign: 'center', fontVariant: ['tabular-nums'] },
  income: { color: colors.good },
  sub: { ...type.caption, color: colors.mute, textAlign: 'center' },
  notice: { ...type.body, color: colors.ink, textAlign: 'center', marginTop: spacing.sm },
  rows: { marginTop: spacing.md },
  card: { marginTop: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.soft, gap: spacing.sm },
  cardText: { ...type.body, color: colors.ink },
  messageHead: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  messageTitle: { ...type.bodyBold, color: colors.ink },
  fullImage: { flex: 1 },
  fullClose: { margin: spacing.lg },
}))

// Observe the single record so a saved change re-renders the screen.
export default withObservables(['transaction'], ({ transaction }) => ({ transaction: transaction.observe() }))(TransactionDetail)
