// Settings > Categories: add, rename, hide, and delete the user's own with its payments moved.
import React, { useState } from 'react'
import { View, Text, Alert, FlatList, Switch } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { Button, Chip, Field, Sheet } from '../components/ui'
import PageModal from '../components/PageModal'
import { observeCategories, addCategory, renameCategory, setCategoryHidden, categoryUsage, deleteCategory } from '../data/categories'
import {
  MAX_CATEGORY_NAME, allCategories, categoryLabel, isCatchAll, setCategoryDefs,
} from '../constants/categories'
import { SegmentedControl } from '../components/kit'
import { categoryChartColor } from '../services/ActivityView'
import { moveTargets } from '../services/KindView'
import { toPlain } from '../data/util'
import { afterChange } from '../services/PostChange'
import { buzz } from '../services/Haptics'

const failed = (e) => {
  console.error('Changing a category failed', e)
  Alert.alert('That did not work', 'Please try again.')
}

const SIDES = [{ value: 'spending', label: 'Spending' }, { value: 'income', label: 'Income' }]

/** category: null to add a new one, on the side `income` says. */
function NameForm({ category, income, onClose }) {
  const styles = useStyles()
  const [name, setName] = useState(category ? category.label : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      const result = category ? await renameCategory(category.value, name) : await addCategory({ name, income })
      if (!result.ok) { setError(result.error); setBusy(false); return }
      buzz()
      onClose()
    } catch (e) { setBusy(false); failed(e) }
  }

  return (
    <Sheet visible onClose={onClose} title={category ? 'Rename category' : income ? 'New income category' : 'New category'}>
      <Field label="Name" value={name} maxLength={MAX_CATEGORY_NAME} onChangeText={(v) => { setName(v); setError('') }}
        onSubmitEditing={save} returnKeyType="done" style={styles.field} />
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title="Save" onPress={save} disabled={busy} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

/** Asked only when payments or rules use the category being deleted. */
function MoveForm({ category, usage, onMove, onClose }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [target, setTarget] = useState(null)
  return (
    <Sheet visible onClose={onClose} title={`Delete ${category.label}?`}>
      <Text style={styles.hint}>
        {usage.payments} payment{usage.payments === 1 ? '' : 's'} and {usage.rules} merchant rule{usage.rules === 1 ? '' : 's'} use it.
        Choose where they go.{usage.budgets ? ' Its budget is removed.' : ''} This cannot be undone.
      </Text>
      <View style={styles.chips}>
        {moveTargets(category.value).map(c => (
          <Chip key={c.value} label={c.label} color={categoryChartColor(c.value, colors.chart)} selected={target === c.value}
            onPress={() => setTarget(c.value)} />
        ))}
      </View>
      <Button title={target ? `Move to ${categoryLabel(target)} and delete` : 'Choose a category first'} variant="danger"
        disabled={!target} onPress={() => onMove(target)} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

function Categories({ rows, onClose }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [editing, setEditing] = useState(undefined) // undefined: closed, null: new, else the category
  const [moving, setMoving] = useState(null) // { category, usage }
  // The table is the source here, so the list is right as soon as a row changes.
  setCategoryDefs(rows.map(toPlain))
  const [side, setSide] = useState('spending')
  const income = side === 'income'
  const list = allCategories(income)

  const hide = (category, hidden) => setCategoryHidden(category.value, hidden).then(buzz).catch(failed)

  const remove = async (category, moveTo = null) => {
    try {
      const result = await deleteCategory(category.value, moveTo)
      if (!result.ok) return
      setMoving(null)
      buzz()
      afterChange().catch(() => {})
    } catch (e) { failed(e) }
  }

  const askDelete = async (category) => {
    try {
      const usage = await categoryUsage(category.value)
      if (usage.inUse) { setMoving({ category, usage }); return }
      Alert.alert(`Delete ${category.label}?`, usage.budgets ? 'Its budget is removed too.' : 'No payments use it.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => remove(category) },
      ])
    } catch (e) { failed(e) }
  }

  return (
    <PageModal title="Categories" onClose={onClose}>
      <FlatList
        data={list}
        extraData={rows}
        keyExtractor={c => c.value}
        ListHeaderComponent={
          <View>
            <SegmentedControl accessibilityLabel="Spending or income categories" options={SIDES} value={side} onChange={setSide} style={styles.field} />
            <Text style={styles.hint}>
              {income ? 'For money you receive. ' : 'For money you spend. '}Switch one off to hide it from the choices. Old payments keep showing it.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.top}>
              <Ionicons name={`${item.icon}-outline`} size={22} color={categoryChartColor(item.value, colors.chart)} />
              <Text style={styles.name}>{item.label}{item.hidden ? ' (hidden)' : ''}</Text>
              {isCatchAll(item.value) ? null : (
                <Switch value={!item.hidden} onValueChange={(on) => hide(item, !on)} trackColor={{ true: colors.primary, false: colors.line }}
                  thumbColor={colors.surface} accessibilityLabel={`Show ${item.label} in choices`} />
              )}
            </View>
            <View style={styles.actions}>
              <Button title="Rename" variant="ghost" onPress={() => setEditing(item)} />
              {item.isCustom ? <Button title="Delete" variant="danger" onPress={() => askDelete(item)} /> : null}
            </View>
          </View>
        )}
      />
      <Button title={income ? 'New income category' : 'New category'} onPress={() => setEditing(null)} />
      {editing !== undefined ? <NameForm category={editing} income={income} onClose={() => setEditing(undefined)} /> : null}
      {moving ? <MoveForm {...moving} onClose={() => setMoving(null)} onMove={(target) => remove(moving.category, target)} /> : null}
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  row: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  name: { ...type.bodyLargeBold, color: colors.ink, flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  field: { marginBottom: spacing.md },
  error: { ...type.bodyBold, color: colors.alert, marginBottom: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
}))

export default withObservables([], () => ({
  rows: observeCategories(),
}))(Categories)
