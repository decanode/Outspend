// Settings > Tidy old payments: what the bundled merchant list would change on saved payments.
// Nothing is chosen in advance and nothing changes until the user confirms; applying can be undone.
import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, Alert, FlatList, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { Button, EmptyState } from '../components/ui'
import PageModal from '../components/PageModal'
import { listReview, applyReview, undoReview, reviewUndoInfo } from '../data/review'
import { groupReview, toggleGroup, reviewEffect, reviewEffectText } from '../services/KindView'
import { formatMoney } from '../services/Analytics'
import { afterChange } from '../services/PostChange'
import { buzz } from '../services/Haptics'
import { formatDate, formatDateTime } from '../utils/format'

const count = (n) => `${n} payment${n === 1 ? '' : 's'}`

const readReview = async () => {
  const [items, undo] = await Promise.all([listReview(), reviewUndoInfo()])
  return { groups: groupReview(items), undo }
}

const Check = ({ state, label, hint, onPress }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const icon = state === true ? 'checkbox' : state === 'mixed' ? 'remove-circle-outline' : 'square-outline'
  return (
    <TouchableOpacity style={styles.check} onPress={onPress} accessibilityRole="checkbox"
      accessibilityState={{ checked: state }} accessibilityLabel={`${label}. ${hint}`}>
      <Ionicons name={icon} size={24} color={state ? colors.primary : colors.mute} />
      <View style={styles.middle}>
        <Text style={styles.title}>{label}</Text>
        <Text style={styles.sub}>{hint}</Text>
      </View>
    </TouchableOpacity>
  )
}

export default function TidyPayments({ onClose }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [data, setData] = useState(null) // { groups, undo }
  const [selected, setSelected] = useState(() => new Set())
  const [open, setOpen] = useState(null) // key of the expanded group
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const show = (next) => { setData(next); setSelected(new Set()) }

  useEffect(() => {
    let alive = true
    readReview().then(next => { if (alive) setData(next) }).catch(e => {
      console.error('Could not check old payments', e)
      if (!alive) return
      setData({ groups: [], undo: null })
      setNotice('Old payments could not be checked. Close this page and try again.')
    })
    return () => { alive = false }
  }, [])

  const run = async (job) => {
    if (busy) return
    setBusy(true)
    try {
      setNotice(await job())
      buzz()
      await afterChange().catch(e => console.error('Update after review failed', e))
      // The list is not live: it is read again after every apply and undo.
      show(await readReview())
    } catch (e) {
      console.error('Tidying old payments failed', e)
      Alert.alert('That did not work', 'Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const items = data ? data.groups.flatMap(g => g.items) : []
  const chosen = items.filter(i => selected.has(i.id))

  const apply = () =>
    Alert.alert(`Change ${count(chosen.length)}?`, reviewEffectText(reviewEffect(chosen)), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Apply', onPress: () => run(async () => {
        const result = await applyReview(chosen)
        const skipped = result.skipped ? ` ${result.skipped} had changed meanwhile and were left alone.` : ''
        return `Changed ${count(result.applied)}.${skipped}`
      }) },
    ])

  const undo = () => run(async () => {
    const result = await undoReview()
    const skipped = result.skipped ? ` ${result.skipped} were edited since and keep the newer values.` : ''
    return `Put back ${count(result.restored)}.${skipped}`
  })

  const toggleOne = (id) => setSelected(current => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const renderGroup = ({ item: group }) => {
    const picked = group.items.filter(i => selected.has(i.id)).length
    const state = picked === 0 ? false : picked === group.items.length ? true : 'mixed'
    const expanded = open === group.key
    const sureness = group.confidence === 'sure' ? 'Clear match' : 'Please check'
    return (
      <View style={styles.group}>
        <Check state={state} label={`${group.title}, ${count(group.items.length)}`}
          hint={`${sureness}. ${group.change}${group.from ? ` (now ${group.from})` : ''}`}
          onPress={() => setSelected(current => toggleGroup(current, group))} />
        <TouchableOpacity style={styles.expand} onPress={() => setOpen(expanded ? null : group.key)} accessibilityRole="button"
          accessibilityState={{ expanded }} accessibilityLabel={`${expanded ? 'Hide' : 'Show'} payments for ${group.title}`}>
          <Text style={styles.expandText}>{expanded ? 'Hide payments' : 'Show payments'}</Text>
          <Ionicons name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'} size={18} color={colors.ink} />
        </TouchableOpacity>
        {expanded ? group.items.map(i => (
          <View key={i.id} style={styles.inner}>
            <Check state={selected.has(i.id)} label={formatMoney(i.row.amount, i.row.currency)} hint={formatDate(i.row.timestamp)}
              onPress={() => toggleOne(i.id)} />
          </View>
        )) : null}
      </View>
    )
  }

  return (
    <PageModal title="Tidy old payments" onClose={onClose}>
      {notice ? <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {data && data.undo ? (
        <Button title={`Undo last change (${count(data.undo.count)}, ${formatDateTime(data.undo.appliedAt)})`}
          variant="secondary" onPress={undo} disabled={busy} />
      ) : null}
      {!data || busy ? <ActivityIndicator color={colors.primary} accessibilityLabel="Working" /> : null}
      {data ? (
        <FlatList
          data={data.groups}
          keyExtractor={g => g.key}
          extraData={[selected, open]}
          renderItem={renderGroup}
          ListHeaderComponent={data.groups.length ? (
            <Text style={styles.hint}>Outspend’s shop list suggests these. Tick the ones that are right. Nothing changes until you apply.</Text>
          ) : null}
          ListEmptyComponent={<EmptyState title="Nothing to tidy" hint="There are no suggestions for your saved payments." />}
        />
      ) : <View style={styles.middle} />}
      {data && data.groups.length ? (
        <Button title={chosen.length ? `Apply to ${count(chosen.length)}` : 'Tick payments to change'} onPress={apply}
          disabled={!chosen.length || busy} />
      ) : null}
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginVertical: spacing.sm },
  notice: { ...type.body, color: colors.good, marginBottom: spacing.sm },
  group: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.xs },
  middle: { flex: 1 },
  title: { ...type.bodyBold, color: colors.ink },
  sub: { ...type.caption, color: colors.mute },
  expand: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: spacing.xxxl },
  expandText: { ...type.bodyBold, color: colors.ink },
  inner: { paddingLeft: spacing.xxxl },
}))
