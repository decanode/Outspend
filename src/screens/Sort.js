import React, { useEffect, useMemo, useRef, useState } from 'react'
import KindSheet, { KindRow, SuggestionCard } from '../components/KindSheet'
import { quickCategories } from '../services/EntryInput'
import { suggestionFor } from '../services/MerchantSuggest'
import { effectiveKind, takesIncomeCategory, categoryAllowed } from '../services/MoneyKind'
import askRegularSalary from '../components/askSalary'
import { useApp } from '../AppContext'
import { kindChoices, kindNow, changeText } from '../services/KindView'
import { fetchRules } from '../data/rules'
import { categoryLabel } from '../constants/categories'
import { View, Text, TouchableOpacity, ScrollView, KeyboardAvoidingView, Modal, Alert } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { Button, Field } from '../components/ui'
import CategoryPicker, { FoodSubChips } from '../components/CategoryPicker'
import SwipeCard from '../components/SwipeCard'
import useReduceMotion from '../components/useReduceMotion'
import { buildSortQueue } from '../services/SortQueue'
import { clockTime } from '../services/TodayText'
import { formatMoney } from '../services/Analytics'
import { UNKNOWN_VENDOR, suggestPattern } from '../services/RuleEngine'
import { afterChange } from '../services/PostChange'
import { nameUnknownTransactionWithUndo, undoNaming } from '../data/naming'
import { mergeDuplicateWithUndo, undoMerge, keepBothPayments, reopenDuplicate } from '../data/duplicates'
import { updateTransaction } from '../data/transactions'
import { toPlain } from '../data/util'
import { dayLabel } from '../utils/format'
import { buzz } from '../services/Haptics'

const changed = () => { afterChange().catch(() => {}) }

const isIncoming = (tx) => tx.type === 'CREDIT' || tx.type === 'REFUND'

const whenText = (ts) => {
  const day = dayLabel(ts)
  return `${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day} at ${clockTime(ts)}`
}

const describe = (tx) =>
  `${isIncoming(tx) ? 'Received' : 'Paid'}${tx.payment_mode ? ` by ${tx.payment_mode}` : ''}, ${whenText(tx.timestamp)}`

/** A payment waiting for a name. */
function NameCard({ tx, history, rules, draft,reduceMotion, onName, onSkip, onDismiss }) {
  const styles = useStyles()
  const [name, setName] = useState(() => (draft ? draft.name : tx.merchant === UNKNOWN_VENDOR ? '' : tx.merchant))
  const [category, setCategory] = useState(draft ? draft.category : null)
  const [sub, setSub] = useState(draft ? draft.sub : null)
  const [kind, setKindDraft] = useState(draft ? draft.kind : null)
  const [rememberKind, setRememberKind] = useState(draft ? !!draft.rememberKind : false)
  const [choosingKind, setChoosingKind] = useState(false)
  const [picking, setPicking] = useState(false)
  const [hint, setHint] = useState('')
  const from = isIncoming(tx)
  const plain = toPlain(tx)
  // What it will count as decides which side's categories are offered (N15).
  const forIncome = takesIncomeCategory({ ...plain, kind: kind || plain.kind })
  const [openedAt] = useState(() => Date.now())
  // Ranked once per side, so the choices do not move under the finger.
  const likely = useMemo(
    () => quickCategories({ ...toPlain(tx), kind: forIncome ? 'INCOME' : kind || tx.kind }, history.map(toPlain), openedAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [forIncome]
  )
  // A category picked from "More" takes the last quick button.
  const quick = !category || likely.includes(category) ? likely : [...likely.slice(0, -1), category]
  const suggestion = rules ? suggestionFor(plain, { rules }) : null
  // The guess only fills in the card; nothing is saved before "Name it and remember".
  const newKind = suggestion && suggestion.proposed.kind !== suggestion.current.kind ? suggestion.proposed.kind : null
  const newCategory = suggestion && (suggestion.proposed.category !== suggestion.current.category || suggestion.proposed.sub !== suggestion.current.sub)
  const used = !!suggestion && (!newKind || kind === newKind) &&
    (!newCategory || (category === suggestion.proposed.category && (sub || null) === suggestion.proposed.sub))
  const accept = () => {
    if (newKind) setKindDraft(newKind)
    if (newCategory) { setCategory(suggestion.proposed.category); setSub(suggestion.proposed.sub) }
  }
  const pick = (value, nextSub = null) => { setCategory(value); setSub(nextSub) }

  const submit = () => {
    if (!name.trim()) {
      setHint(`Type who this was ${from ? 'from' : 'to'}, then save.`)
      return false
    }
    return onName(tx, { name: name.trim(), category, sub, kind, rememberKind })
  }

  return (
    <View style={styles.body}>
      <SwipeCard onSwipeRight={submit} onSwipeLeft={onSkip} reduceMotion={reduceMotion} style={styles.card}>
        <Text style={styles.amount}>{formatMoney(tx.amount, tx.currency)}</Text>
        <Text style={styles.cardText}>{describe(tx)}</Text>
        <Text style={styles.question}>{from ? 'Who sent it?' : 'What was it?'}</Text>
        {tx.raw_text ? <View style={styles.snippet}><Text style={styles.snippetText} numberOfLines={4}>{tx.raw_text}</Text></View> : null}
      </SwipeCard>

      <Field label={from ? 'Received from' : 'Paid to'} placeholder="Shop or person" value={name}
        onChangeText={(v) => { setName(v); setHint('') }} onSubmitEditing={submit} returnKeyType="done" />
      {hint ? <Text style={styles.hint} accessibilityLiveRegion="polite">{hint}</Text> : null}

      {suggestion ? <SuggestionCard text={changeText(suggestion)} used={used} onAccept={accept} /> : null}

      <View style={styles.categories}>
        {quick.map(c => (
          <TouchableOpacity key={c} style={[styles.category, category === c && styles.categorySelected]} onPress={() => pick(category === c ? null : c)}
            accessibilityRole="button" accessibilityState={{ selected: category === c }}>
            <Text style={[styles.categoryText, category === c && styles.categoryTextSelected]}>{categoryLabel(c)}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity style={styles.category} onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel="More categories">
          <Text style={styles.categoryText}>More</Text>
        </TouchableOpacity>
      </View>
      <FoodSubChips category={category} sub={sub} onChange={setSub} />
      <KindRow value={kind ? kindChoices(plain).find(c => c.kind === kind)?.label || kindNow(plain) : kindNow(plain)}
        onPress={() => setChoosingKind(true)} />

      <View style={styles.actions}>
        <TouchableOpacity style={styles.skip} onPress={onSkip} accessibilityRole="button" accessibilityHint="Keeps it for later">
          <Text style={styles.skipText}>Skip</Text>
        </TouchableOpacity>
        <Button title="Name it and remember" onPress={submit} style={styles.main} />
      </View>
      <Button title="Not needed, dismiss" variant="ghost" onPress={() => onDismiss(tx)} />
      <Text style={styles.footnote}>Or swipe the card right to name, left to skip</Text>

      <CategoryPicker visible={picking} onClose={() => setPicking(false)} offerApplyAll={false}
        current={category} currentSub={sub} income={forIncome} onSelect={(c, _all, s) => { pick(c, s); setPicking(false) }} />
      {choosingKind ? (
        <KindSheet choices={kindChoices(plain)} current={kind || effectiveKind(plain)} initialRemember={rememberKind}
          payee={suggestPattern(tx) ? name.trim() || 'this payee' : null} canReset={!!kind} onClose={() => setChoosingKind(false)}
          onSave={(next, { remember }) => {
            // The answer it already has needs no saving, unless it is to be remembered.
            const chosen = next && (remember || next !== effectiveKind(plain)) ? next : null
            setKindDraft(chosen)
            if (category && !categoryAllowed({ ...plain, kind: chosen || plain.kind }, category)) pick(null)
            setRememberKind(remember)
            setChoosingKind(false)
          }} />
      ) : null}
    </View>
  )
}

function PaymentSummary({ label, tx }) {
  const styles = useStyles()
  return (
    <View style={styles.snippet}>
      <Text style={styles.snippetTitle}>{label}: {tx.merchant}, {formatMoney(tx.amount, tx.currency)}</Text>
      <Text style={styles.snippetText}>{describe(tx)}</Text>
      {tx.raw_text ? <Text style={styles.snippetText} numberOfLines={3}>{tx.raw_text}</Text> : null}
    </View>
  )
}

/** Two messages that may be one payment. Swiping right does nothing here: nothing is hidden by accident. */
function DuplicateCard({ tx, original, reduceMotion, onSame, onBoth, onSkip }) {
  const styles = useStyles()
  return (
    <View style={styles.body}>
      <SwipeCard onSwipeLeft={onSkip} reduceMotion={reduceMotion} style={styles.card}>
        <Text style={styles.amount}>{formatMoney(tx.amount, tx.currency)}</Text>
        <Text style={styles.question}>Is this one payment, seen twice?</Text>
        <PaymentSummary label="First" tx={original} />
        <PaymentSummary label="Second" tx={tx} />
      </SwipeCard>
      <Text style={styles.footnote}>Both are counted until you decide. &quot;Same payment&quot; hides the second one.</Text>
      <Button title="Two payments, keep both" onPress={() => onBoth(tx)} />
      <Button title="Same payment, count once" variant="secondary" onPress={() => onSame(tx, original)} />
      <Button title="Skip" variant="ghost" onPress={onSkip} />
      <Text style={styles.footnote}>Or swipe the card left to skip</Text>
    </View>
  )
}

/** The deck. Mounted only while open, so skips and undo history belong to one visit. */
function SortDeck({ txs, onClose, reduceMotion }) {
  const styles = useStyles()
  const { colors, isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const { bumpPrefs } = useApp()
  const [skipped, setSkipped] = useState(() => new Set())
  const [history, setHistory] = useState([]) // [{ key, draft, revert }]
  const [front, setFront] = useState(null) // the card brought back by Undo
  const [round, setRound] = useState(0) // remounts the card after Undo
  const [drafts, setDrafts] = useState({})
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const [rules, setRules] = useState(null) // for list suggestions; a saved or undone rule changes them
  useEffect(() => {
    let alive = true
    fetchRules().then(found => { if (alive) setRules(found) }).catch(e => console.error('Could not load rules', e))
    return () => { alive = false }
  }, [history.length])

  const queue = useMemo(() => buildSortQueue(txs.map(toPlain)), [txs])
  const byId = useMemo(() => new Map(txs.map(t => [t.id, t])), [txs])
  const waiting = queue.filter(c => !skipped.has(c.key))
  const card = waiting.find(c => c.key === front) || waiting[0] || null
  const skippedLeft = queue.length - waiting.length

  // Runs one action at a time. Returns false when nothing changed, so a swiped card comes back.
  const run = async (task) => {
    if (busy.current) return false
    busy.current = true
    try {
      return await task()
    } catch (e) {
      console.error('Sort action failed', e)
      Alert.alert('That did not work', 'Please check this payment and try again.')
      return false
    } finally {
      busy.current = false
    }
  }

  const record = (entry, message = '') => {
    buzz() // every accept and skip ends here
    setHistory(h => [...h, entry])
    setFront(null)
    setNotice(message)
  }

  const skip = () => {
    if (busy.current || !card) return false
    const { key } = card
    setSkipped(s => new Set(s).add(key))
    record({ key, revert: async () => setSkipped(s => { const next = new Set(s); next.delete(key); return next }) })
    return true
  }

  const name = (tx, draft) => run(async () => {
    const key = card.key
    const { updated, undo } = await nameUnknownTransactionWithUndo(tx, draft.name, draft.category,
      { sub: draft.sub, kind: draft.kind, rememberKind: draft.rememberKind })
    if (!updated) return false
    record({ key, draft, revert: async () => { await undoNaming(undo); changed() } },
      updated > 1 ? `Rule saved. ${updated} matching payments updated.` : '')
    changed()
    if (draft.category) askRegularSalary(tx, draft.category, bumpPrefs)
    return true
  })

  const dismiss = (tx) => run(async () => {
    const key = card.key
    await updateTransaction(tx, { needs_review: false })
    record({ key, revert: async () => { await updateTransaction(tx, { needs_review: true }); changed() } }, 'Dismissed.')
    changed()
    return true
  })

  const keepBoth = (tx) => run(async () => {
    const key = card.key
    const result = await keepBothPayments(tx.id)
    if (!result.ok) return false
    record({ key, revert: () => reopenDuplicate(tx.id) }, 'Kept both.')
    return true
  })

  const merge = (tx, original) => {
    const key = card.key
    const hide = () => run(async () => {
      const result = await mergeDuplicateWithUndo(tx.id, original.id)
      if (!result.ok) {
        if (result.reason === 'has_splits') {
          Alert.alert('This payment is split', 'The second payment is split with others. Remove the split in its details first, or keep both.')
        }
        if (result.reason === 'passing') {
          Alert.alert('This payment is passing through', 'It is linked to a passing-through record, so it cannot be merged into a cash withdrawal. Keep both.')
        }
        return false
      }
      record({ key, revert: async () => { await undoMerge(result.undo); changed() } }, 'Counted once.')
      changed()
      return true
    })
    if (tx.notes || tx.tags || tx.receipt_path) {
      Alert.alert('Hide the second payment?', 'Its note, tags or receipt are hidden along with it.',
        [{ text: 'Cancel', style: 'cancel' }, { text: 'Hide it', onPress: hide }])
    } else hide()
  }

  const undo = () => run(async () => {
    const last = history[history.length - 1]
    if (!last) return false
    await last.revert()
    setHistory(h => h.slice(0, -1))
    setDrafts(d => ({ ...d, [last.key]: last.draft }))
    setFront(last.key)
    setRound(r => r + 1)
    setNotice('Undone.')
    return true
  })

  const restart = () => {
    setSkipped(new Set())
    setHistory([])
    setNotice('')
  }

  const tx = card ? byId.get(card.id) : null
  const original = card && card.originalId ? byId.get(card.originalId) : null

  let body
  if (card && card.kind === 'name' && tx) {
    body = (
      <NameCard key={`${card.key}:${round}`} tx={tx} history={txs} rules={rules} draft={drafts[card.key]} reduceMotion={reduceMotion}
        onName={name} onSkip={skip} onDismiss={dismiss} />
    )
  } else if (tx && original) {
    body = (
      <DuplicateCard key={`${card.key}:${round}`} tx={tx} original={original} reduceMotion={reduceMotion}
        onSame={merge} onBoth={keepBoth} onSkip={skip} />
    )
  } else {
    body = (
      <View style={styles.done}>
        <Ionicons name="checkmark-circle-outline" size={56} color={colors.good} style={styles.doneIcon} />
        <Text style={styles.doneTitle}>{skippedLeft ? 'Saved for later' : 'All sorted'}</Text>
        <Text style={styles.doneText}>
          {skippedLeft ? 'The ones you skipped stay here until you sort them.' : 'No payments are waiting.'}
        </Text>
        {skippedLeft ? <Button title="Go through skipped ones" variant="secondary" onPress={restart} /> : null}
        <Button title="Done" onPress={onClose} />
      </View>
    )
  }

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top + 12 }]} behavior="padding">
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.top}>
        <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close-outline" size={28} color={colors.ink} />
        </TouchableOpacity>
        <Text style={styles.counter} accessibilityRole="header">
          {card ? `${history.length + 1} of ${history.length + waiting.length}` : 'Sort'}
        </Text>
        <TouchableOpacity style={styles.undo} onPress={undo} disabled={!history.length} accessibilityRole="button"
          accessibilityState={{ disabled: !history.length }}>
          <Text style={[styles.undoText, !history.length && styles.dim]}>Undo</Text>
        </TouchableOpacity>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {notice ? <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}
        {body}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

/** Full-screen "swipe to sort". `txs` are the live transaction records. */
export default function Sort({ visible, onClose, txs }) {
  const reduceMotion = useReduceMotion()
  return (
    <Modal visible={visible} onRequestClose={onClose} animationType={reduceMotion ? 'none' : 'slide'} statusBarTranslucent navigationBarTranslucent>
      {visible ? <SortDeck txs={txs} onClose={onClose} reduceMotion={reduceMotion} /> : null}
    </Modal>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, gap: spacing.md },
  close: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  counter: { ...type.title, color: colors.ink },
  undo: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  undoText: { ...type.bodyLargeBold, color: colors.ink },
  dim: { opacity: 0.4 },
  content: { padding: spacing.xl, gap: spacing.md },
  notice: { ...type.body, color: colors.good, textAlign: 'center' },
  body: { gap: spacing.md },
  card: { borderRadius: radius.xl, backgroundColor: colors.hero, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl, gap: spacing.sm, minHeight: 240 },
  amount: { ...type.hero, color: colors.onHero, textAlign: 'center' },
  cardText: { ...type.body, color: colors.onHero, textAlign: 'center' },
  question: { ...type.title, color: colors.onHero, textAlign: 'center', marginTop: spacing.md },
  snippet: { alignSelf: 'stretch', borderRadius: radius.sm, backgroundColor: `${colors.onHero}24`, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.xs },
  snippetTitle: { ...type.bodyBold, color: colors.onHero },
  snippetText: { ...type.caption, color: colors.onHero },
  hint: { ...type.body, color: colors.alert },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  category: { flexGrow: 1, flexBasis: '45%', minHeight: 56, borderRadius: radius.md, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  categorySelected: { backgroundColor: colors.primary },
  categoryText: { ...type.bodyBold, color: colors.ink, textAlign: 'center' },
  categoryTextSelected: { color: colors.onPrimary },
  actions: { flexDirection: 'row', gap: spacing.md },
  skip: { flex: 1, minHeight: 56, borderRadius: radius.xl, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  skipText: { ...type.bodyBold, color: colors.ink },
  main: { flex: 2, minHeight: 56, borderRadius: radius.xl },
  footnote: { ...type.caption, color: colors.mute, textAlign: 'center' },
  done: { gap: spacing.md, paddingTop: spacing.xxxl },
  doneIcon: { alignSelf: 'center' },
  doneTitle: { ...type.heading, color: colors.ink, textAlign: 'center' },
  doneText: { ...type.body, color: colors.mute, textAlign: 'center' },
}))
