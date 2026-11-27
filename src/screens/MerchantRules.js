import React, { useState } from 'react'
import { View, Text, Alert, FlatList } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { makeStyles } from '../theme/ThemeContext'
import { observeRules, updateRule, deleteRule, createRule } from '../data/rules'
import { Button, Chip, EmptyState, Field, Sheet } from '../components/ui'
import PageModal from '../components/PageModal'
import { buzz } from '../services/Haptics'
import CategoryPicker from '../components/CategoryPicker'
import { categoryWithSub, kindLabel } from '../services/KindView'
import { subOf, isIncomeValue } from '../constants/categories'
import { SegmentedControl } from '../components/kit'
import { KIND } from '../services/MoneyKind'

const SIDES = [{ value: 'spending', label: 'Spending' }, { value: 'income', label: 'Income' }]

const RuleForm = (props) => (props.visible ? <RuleFormBody {...props} /> : null)

function RuleFormBody({ visible, rule, onClose }) {
  const styles = useStyles()
  const [pattern, setPattern] = useState(rule ? rule.pattern : '')
  const [merchant, setMerchant] = useState(rule ? rule.mapped_merchant : '')
  const [category, setCategory] = useState(rule ? rule.category : null)
  const [sub, setSub] = useState(rule ? rule.category_sub : null)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  // A rule with a usual kind keeps to that side's categories; one without may be either (N15).
  const ruleKind = rule ? rule.kind : null
  const [forIncome, setForIncome] = useState(ruleKind ? ruleKind === KIND.INCOME : isIncomeValue(category))
  const chooseSide = (side) => {
    setForIncome(side === 'income')
    setCategory(null)
    setSub(null)
  }

  const save = async () => {
    if (!pattern.trim() || !merchant.trim()) return setError('Both the text to match and the merchant name are required.')
    if (/^\/.+\/[a-z]*$/i.test(pattern.trim())) {
      try { new RegExp(pattern.trim().slice(1, pattern.trim().lastIndexOf('/'))) } catch { return setError('That regular expression is not valid.') }
    }
    if (rule) await updateRule(rule, { pattern: pattern.trim(), mapped_merchant: merchant.trim(), category, category_sub: subOf(category, sub) })
    else await createRule({ pattern, mapped_merchant: merchant, category, category_sub: sub })
    buzz()
    onClose()
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={rule ? 'Edit rule' : 'New rule'}>
      <Field label="When a message or merchant contains" value={pattern} onChangeText={setPattern} placeholder="chaiwala@ybl" autoCapitalize="none" style={styles.field} />
      <Field label="Name it" value={merchant} onChangeText={setMerchant} placeholder="Chai Point" style={styles.field} />
      {ruleKind ? null : (
        <SegmentedControl accessibilityLabel="Which categories" options={SIDES} value={forIncome ? 'income' : 'spending'}
          onChange={chooseSide} style={styles.field} />
      )}
      <Chip label={categoryWithSub(category, sub) || 'Category (optional)'} selected={!!category} onPress={() => setPicking(true)} />
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title="Save" onPress={save} style={styles.save} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
      <CategoryPicker visible={picking} onClose={() => setPicking(false)} offerApplyAll={false} current={category} currentSub={sub} income={forIncome}
        onSelect={(c, _all, s) => { setCategory(c); setSub(s); setPicking(false) }} />
    </Sheet>
  )
}

function MerchantRules({ rules, onClose }) {
  const styles = useStyles()
  const [editing, setEditing] = useState(undefined) // undefined: closed, null: new, model: edit

  const confirmDelete = (rule) =>
    Alert.alert('Delete rule?', 'Transactions already updated by this rule keep their names.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteRule(rule); buzz() } },
    ])

  return (
    <PageModal title="Merchant rules" onClose={onClose}>
      <FlatList
        data={rules}
        keyExtractor={r => r.id}
        ListEmptyComponent={<EmptyState title="No rules yet" hint='Rules are created when you name an unknown payment in Sort, or tap "New rule".' />}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.name}>{item.mapped_merchant}</Text>
            <Text style={styles.sub}>matches “{item.pattern}”{item.category ? `, category ${categoryWithSub(item.category, item.category_sub)}` : ''}{item.kind ? `, counts as ${kindLabel(item.kind).toLowerCase()}` : ''}</Text>
            <View style={styles.actions}>
              <Button title="Edit" variant="ghost" onPress={() => setEditing(item)} />
              <Button title="Delete" variant="danger" onPress={() => confirmDelete(item)} />
            </View>
          </View>
        )}
      />
      <Button title="New rule" onPress={() => setEditing(null)} />
      <RuleForm visible={editing !== undefined} rule={editing || null} onClose={() => setEditing(undefined)} />
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  row: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { ...type.bodyLargeBold, color: colors.ink },
  sub: { ...type.body, color: colors.mute, marginTop: spacing.xs },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  field: { marginBottom: spacing.md },
  error: { ...type.bodyBold, color: colors.alert, marginVertical: spacing.sm },
  save: { marginTop: spacing.sm },
}))

export default withObservables([], () => ({ rules: observeRules() }))(MerchantRules)
