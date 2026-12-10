import React, { useCallback, useEffect, useState } from 'react'
import { ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import PageModal from '../PageModal'
import { Button, Chip, DateField, Field, Sheet } from '../ui'
import { ListRow } from '../kit'
import AccountSetup from '../accounts/AccountSetup'
import AssetSheet from './AssetSheet'
import VoyageScene from './VoyageScene'
import { makeStyles, useTheme } from '../../theme/ThemeContext'
import { formatMoney } from '../../regions'
import { parseDateInput } from '../../utils/format'
import { fieldAmount } from '../../services/EntryInput'
import { BUDGET_LINES, budgetFromLines, incomeFrom, LOAN_TYPES, loanDraftFrom, liveOwed } from '../../services/VoyageSetup'
import { assetTypeLabel } from '../../services/Assets'
import { createLoan } from '../../data/loans'
import {
  loadSetupFacts, loadVoyageState, saveHouseholdBudget, saveVoyageIncome, setVoyageGentle, completeVoyageSetup, commitVoyageState,
} from '../../data/voyage'
import { afterChange } from '../../services/PostChange'
import { buzz } from '../../services/Haptics'

const STEPS = 5
const signed = (n) => `${n < 0 ? '-' : ''}${formatMoney(Math.abs(n))}`

/**
 * N23 Voyage set-up, five short steps: household budget, take-home pay, loans, what you own, the reveal.
 * Every step can be skipped, nothing is saved until Next, and everything can be changed again later.
 * Savings and cash are not asked twice: they come from Banks and cards.
 */
export default function VoyageSetup({ onClose }) {
  const styles = useStyles()
  const { colors, radius, spacing } = useTheme()
  const [step, setStep] = useState(1)
  const [facts, setFacts] = useState(null)
  const [tick, setTick] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState({})
  const [incomeText, setIncomeText] = useState(null) // null = not touched, so the detected salary is offered
  const [loanSheet, setLoanSheet] = useState(false)
  const [assetSheet, setAssetSheet] = useState(null) // { asset } | null
  const [accounts, setAccounts] = useState(false)
  const [reveal, setReveal] = useState(null)

  const reload = useCallback(() => setTick(t => t + 1), [])
  useEffect(() => {
    let alive = true
    loadSetupFacts().then(f => { if (alive) setFacts(f) }).catch(e => console.error('Could not load the set-up', e))
    return () => { alive = false }
  }, [tick])
  useEffect(() => {
    if (step !== 5) return undefined
    let alive = true
    loadVoyageState().then(r => { if (alive) setReveal(r.state) }).catch(e => console.error('Could not work out the voyage', e))
    return () => { alive = false }
  }, [step, tick])

  const budget = budgetFromLines(lines)
  const incomeShown = incomeText !== null ? incomeText : facts && facts.income ? fieldAmount(facts.income) : facts && facts.detectedSalary ? fieldAmount(facts.detectedSalary.amount) : ''

  const go = (n) => { setError(''); setStep(n) }
  const next = async () => {
    setError('')
    setBusy(true)
    try {
      if (step === 1 && budget.total > 0) {
        if (budget.problem) { setError(budget.problem); return }
        await saveHouseholdBudget(budget.lines, budget.total)
        afterChange().catch(() => {})
      }
      if (step === 2 && incomeShown.trim()) {
        const r = incomeFrom(incomeShown)
        if (r.problem) { setError(r.problem); return }
        await saveVoyageIncome(r.value)
      }
      go(step + 1)
    } catch (e) {
      console.error('Could not save this step', e)
      setError('Could not save. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const finish = async () => {
    try {
      if (reveal) await commitVoyageState(reveal)
      await completeVoyageSetup()
      buzz()
    } catch (e) {
      console.error('Could not finish the set-up', e)
    }
    onClose()
  }
  const toggleGentle = async (on) => { await setVoyageGentle(on); reload() }

  const titles = ['Your household budget', 'Your monthly take-home', 'Your loans', 'What you own', 'Your boat']
  return (
    <PageModal title="Set up your voyage" onClose={onClose}>
      <View style={styles.bar} accessibilityLabel={`Step ${step} of ${STEPS}`}>
        {Array.from({ length: STEPS }, (_, i) => <View key={i} style={[styles.seg, { backgroundColor: i < step ? colors.primary : colors.line }]} />)}
      </View>
      <View style={styles.headRow}>
        <Text style={styles.stepText}>Step {step} of {STEPS}</Text>
        {step < STEPS ? <TouchableOpacity onPress={() => go(step + 1)} accessibilityRole="button" accessibilityLabel="Skip this step" style={styles.skip}><Text style={styles.skipText}>Skip</Text></TouchableOpacity> : null}
      </View>
      <Text style={styles.title} accessibilityRole="header">{titles[step - 1]}</Text>

      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        {step === 1 ? (
          <>
            <Text style={styles.sub}>What your home needs each month. The total becomes your overall budget.</Text>
            {facts && facts.overallBudget && budget.total === 0 ? (
              <Text style={styles.note}>You already have an overall budget of {formatMoney(facts.overallBudget)}. Filling these in replaces it. Skip to keep it.</Text>
            ) : null}
            {BUDGET_LINES.map(l => (
              <Field key={l.key} label={l.label} value={lines[l.key] || ''} onChangeText={(v) => { setLines(s => ({ ...s, [l.key]: v })); setError('') }}
                keyboardType="decimal-pad" placeholder="0" style={styles.gap} />
            ))}
            <View style={styles.total}><Text style={styles.totalText}>Total each month</Text><Text style={styles.totalText}>{formatMoney(budget.total)}</Text></View>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Text style={styles.sub}>Used to size the leaks. It stays on this phone.</Text>
            <Field label="Take-home pay each month" value={incomeShown} onChangeText={(v) => { setIncomeText(v); setError('') }} keyboardType="decimal-pad" placeholder="0" style={styles.gap} />
            {facts && facts.detectedSalary ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Found in your messages</Text>
                <Text style={styles.sub}>A salary of {formatMoney(facts.detectedSalary.amount)} from {facts.detectedSalary.merchant}.</Text>
                <Chip label={`Use ${formatMoney(facts.detectedSalary.amount)}`} selected={false} onPress={() => setIncomeText(fieldAmount(facts.detectedSalary.amount))} />
              </View>
            ) : null}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <Text style={styles.sub}>One leak for each loan. A bigger EMI makes a bigger leak. Credit cards are counted from Banks and cards.</Text>
            {facts && facts.loans.length ? facts.loans.map(l => (
              <ListRow key={l.id} icon="alert-circle-outline" title={l.lender} subtitle={`${l.emi > 0 ? `EMI ${formatMoney(l.emi)}` : 'EMI not set'}${l.owedText ? ` · ${l.owedText}` : ''}`} divider />
            )) : <Text style={styles.note}>No loans yet.</Text>}
            <Button title="Add a loan" variant="secondary" onPress={() => setLoanSheet(true)} style={styles.gap} />
          </>
        ) : null}

        {step === 4 ? (
          <>
            <Text style={styles.sub}>This sets your boat. It stays on this phone.</Text>
            {facts ? (
              <>
                <ListRow icon="business-outline" title="Savings and bank accounts" onPress={() => setAccounts(true)}
                  subtitle={facts.balancesUnset ? `${facts.balancesUnset} account${facts.balancesUnset === 1 ? ' has' : 's have'} no balance yet` : 'Taken from Banks and cards'}
                  trailing={formatMoney(facts.savings)} />
                <ListRow icon="wallet-outline" title="Cash" subtitle="Taken from Banks and cards" trailing={formatMoney(facts.cash)} onPress={() => setAccounts(true)} />
                {facts.assets.map(a => (
                  <ListRow key={a.id} icon="diamond-outline" title={a.label} subtitle={assetTypeLabel(a.type)} trailing={formatMoney(a.value)} onPress={() => setAssetSheet({ asset: a })} />
                ))}
                <Button title="Add something you own" variant="secondary" onPress={() => setAssetSheet({ asset: null })} style={styles.gap} />
                <Text style={styles.note}>A rough figure is fine. Add your home too, so a home loan is not shown as a loss. You can change any of this later.</Text>
              </>
            ) : null}
          </>
        ) : null}

        {step === 5 ? (
          <View style={styles.revealWrap}>
            {reveal
              ? <VoyageScene state={reveal} style={{ height: 360, borderRadius: radius.lg, overflow: 'hidden', alignSelf: 'stretch', marginBottom: spacing.lg }} />
              : <View style={styles.boat}><Ionicons name="boat-outline" size={56} color={colors.primary} /></View>}
            {reveal ? (
              <>
                <Text style={styles.revealTitle}>Your boat is a {reveal.tierName}</Text>
                <Text style={styles.sub}>
                  Tier {reveal.tier} of 10.{' '}
                  {reveal.holes.length ? `${reveal.holes.length === 1 ? 'One loan leaks' : `${reveal.holes.length} loans leak`} a little, and Mistri is already patching ${reveal.holes.length === 1 ? 'it' : 'them'}.` : 'No loans. Smooth sailing.'}
                </Text>
                <View style={styles.chips}>
                  <Chip label={`Net worth ${signed(reveal.netWorth)}${reveal.loansEstimated ? ', estimated' : ''} · private`} selected={false} />
                  {reveal.nextTierName ? <Chip label={`Next: ${reveal.nextTierName}`} selected /> : null}
                </View>
              </>
            ) : <Text style={styles.sub}>Working out your boat…</Text>}
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={styles.cardTitle}>Gentle mode</Text>
                <Text style={styles.sub}>Calmer sea. No whirlpool and no sinking, even when the budget runs out.</Text>
              </View>
              <Switch value={facts ? facts.gentle : true} onValueChange={toggleGentle} accessibilityLabel="Gentle mode"
                trackColor={{ true: colors.primary, false: colors.line }} thumbColor={colors.surface} />
            </View>
            <Text style={styles.note}>Your money details are only used inside this app, on this phone.</Text>
          </View>
        ) : null}
        {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      </ScrollView>

      <View style={styles.footer}>
        {step < STEPS
          ? <Button title="Next" onPress={next} disabled={busy} />
          : <Button title="Start the voyage" onPress={finish} />}
        {step > 1 ? <Button title="Back" variant="ghost" onPress={() => go(step - 1)} /> : null}
      </View>

      {loanSheet ? <LoanSheet onClose={() => setLoanSheet(false)} onSaved={() => { setLoanSheet(false); reload() }} /> : null}
      {assetSheet ? <AssetSheet visible asset={assetSheet.asset} onClose={() => setAssetSheet(null)} onSaved={() => { setAssetSheet(null); reload() }} /> : null}
      {accounts ? <AccountSetup onClose={() => { setAccounts(false); reload() }} /> : null}
    </PageModal>
  )
}

const OptionalDate = ({ label, value, onChange }) => (
  <View style={{ marginBottom: 12 }}>
    <DateField label={label} value={value} onChange={onChange} placeholder="Not set" />
    {value ? <Button title="Clear date" variant="ghost" onPress={() => onChange('')} accessibilityLabel={`Clear ${label}`} /> : null}
  </View>
)

function LoanSheet({ onClose, onSaved }) {
  const styles = useStyles()
  const [f, setF] = useState({ type: 'home', name: '', emi: '', rate: '', lastEmi: '', owed: '', borrowed: '' })
  const [error, setError] = useState('')
  const set = (patch) => { setF(s => ({ ...s, ...patch })); setError('') }
  const draft = loanDraftFrom({ ...f, lastEmi: f.lastEmi ? parseDateInput(f.lastEmi) : null })
  const live = draft.fields ? liveOwed(draft.fields) : null

  const save = async () => {
    if (draft.problem) return setError(draft.problem)
    try {
      await createLoan(draft.fields)
      onSaved()
    } catch (e) {
      console.error('Could not save the loan', e)
      setError('Could not save. Please try again.')
    }
  }
  return (
    <Sheet visible onClose={onClose} title="Add a loan">
      <View style={styles.chips}>
        {LOAN_TYPES.map(t => <Chip key={t.key} label={t.label} selected={f.type === t.key} onPress={() => set({ type: t.key })} />)}
      </View>
      <Field label="Name (optional)" value={f.name} onChangeText={(v) => set({ name: v })} placeholder={(LOAN_TYPES.find(t => t.key === f.type) || {}).label} maxLength={40} style={styles.gap} />
      <Field label="Monthly EMI" value={f.emi} onChangeText={(v) => set({ emi: v })} keyboardType="decimal-pad" placeholder="0" style={styles.gap} />
      <Field label="Interest rate a year, in percent (optional)" value={f.rate} onChangeText={(v) => set({ rate: v })} keyboardType="decimal-pad" placeholder="For example 8.5" style={styles.gap} />
      <OptionalDate label="Last EMI (optional)" value={f.lastEmi} onChange={(v) => set({ lastEmi: v })} />
      <Field label="Still owed, from your lender statement (optional)" value={f.owed} onChangeText={(v) => set({ owed: v })} keyboardType="decimal-pad" placeholder="0" style={styles.gap} />
      <Field label="Original loan amount (optional)" value={f.borrowed} onChangeText={(v) => set({ borrowed: v })} keyboardType="decimal-pad" placeholder="0" style={styles.gap} />
      {live && !live.unknown ? (
        <View style={styles.card}>
          <Text style={styles.sub}>Still owed is about <Text style={styles.bold}>{formatMoney(live.value)}</Text>{live.estimated ? ', estimated. Add the figure from your lender statement for an exact patch.' : '.'}</Text>
        </View>
      ) : live ? <Text style={styles.note}>Add the last EMI date or the amount still owed, and the app can work out the rest.</Text> : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title="Save loan" onPress={save} />
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  bar: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  seg: { flex: 1, height: 5, borderRadius: 3 },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepText: { ...type.bodyBold, color: colors.mute },
  skip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md },
  skipText: { ...type.bodyBold, color: colors.primary },
  title: { ...type.heading, color: colors.ink, marginBottom: spacing.sm },
  scroll: { paddingBottom: spacing.xl },
  sub: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  note: { ...type.caption, color: colors.mute, marginBottom: spacing.md },
  gap: { marginBottom: spacing.md },
  bold: { ...type.bodyBold, color: colors.ink },
  total: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: colors.primary, borderRadius: radius.md, padding: spacing.md },
  totalText: { ...type.bodyLargeBold, color: colors.onPrimary },
  card: { backgroundColor: colors.soft, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md },
  cardTitle: { ...type.bodyBold, color: colors.ink, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  error: { ...type.bodyBold, color: colors.alert, marginBottom: spacing.md },
  footer: { gap: spacing.xs, paddingTop: spacing.sm },
  revealWrap: { alignItems: 'center' },
  boat: { width: 112, height: 112, borderRadius: 56, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg },
  revealTitle: { ...type.heading, color: colors.ink, textAlign: 'center', marginBottom: spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.soft, borderRadius: radius.lg, padding: spacing.md, marginVertical: spacing.md, alignSelf: 'stretch' },
  switchText: { flex: 1 },
}))
