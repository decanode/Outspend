import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, FlatList } from 'react-native'
import { makeStyles } from '../theme/ThemeContext'
import { Button, EmptyState } from '../components/ui'
import PageModal from '../components/PageModal'
import TransactionForm from '../components/TransactionForm'
import { loadSkipped, dismissSkipped, REASON_LABELS } from '../services/SkippedLog'
import { createTransaction } from '../data/transactions'
import { skippedInitial, skippedFields } from '../services/EntryInput'
import { afterChange } from '../services/PostChange'
import { formatMoney } from '../services/Analytics'
import { formatDateTime } from '../utils/format'

/**
 * Bank-style messages that mention money but did not become a transaction, with the reason.
 * If one was real, "Add as transaction" records it by hand; "Dismiss" hides it for good.
 */
export default function SkippedMessages({ onClose, onChanged }) {
  const styles = useStyles()
  const [entries, setEntries] = useState([])
  const [adding, setAdding] = useState(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    let alive = true
    loadSkipped().then(s => { if (alive) setEntries(s.entries) })
    return () => { alive = false }
  }, [tick])

  const dismiss = async (id) => { await dismissSkipped(id); reload(); if (onChanged) onChanged() }

  const save = async (values) => {
    const entry = adding
    setAdding(null)
    await createTransaction(skippedFields(entry, values))
    await dismissSkipped(entry.id)
    reload()
    if (onChanged) onChanged()
    afterChange().catch(() => {})
  }

  return (
    <PageModal title="Skipped messages" onClose={onClose}>
      <Text style={styles.hint}>
        These came from a bank-like sender and mention an amount, but were not recorded. If one is a real payment, add it. One-time codes and messages without an amount are not listed.
      </Text>
      <FlatList
        data={entries}
        keyExtractor={e => e.id}
        ListEmptyComponent={<EmptyState title="Nothing was skipped" hint="Everything that looked like a payment has been recorded." />}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.reason}>{REASON_LABELS[item.reason] || item.reason}</Text>
            <Text style={styles.meta}>{formatMoney(item.amount, item.currency)} from {item.sender}</Text>
            <Text style={styles.meta}>{formatDateTime(item.timestamp)}</Text>
            <Text style={styles.body}>{item.body}</Text>
            <View style={styles.actions}>
              <Button title="Add as transaction" onPress={() => setAdding(item)} />
              <Button title="Dismiss" variant="ghost" onPress={() => dismiss(item.id)} />
            </View>
          </View>
        )}
      />
      <TransactionForm
        visible={!!adding}
        title="Add from message"
        initial={adding ? skippedInitial(adding) : {}}
        onClose={() => setAdding(null)}
        onSave={save}
      />
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  row: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  reason: { ...type.bodyBold, color: colors.alert },
  meta: { ...type.body, color: colors.mute, marginTop: spacing.xs },
  body: { ...type.body, color: colors.ink, marginTop: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
}))
