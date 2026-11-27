import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, ScrollView, Alert } from 'react-native'
import PageModal from '../PageModal'
import { Button } from '../ui'
import RecordForm from './RecordForm'
import LegForm from './LegForm'
import Figures from './Figures'
import usePassWrite from './usePassWrite'
import usePassStyles from './styles'
import {
  fetchPass, updateRecord, deleteRecord, reopenRecord, closeRecord, writeOff, undoWriteOff,
  addLeg, updateLeg, removeLeg, replaceHandLeg, rejectHandMatch, listHandMatches, listLegSuggestions, linkableAmount,
} from '../../data/pass'
import { ROLE, availableToLink, isInRole, legTotal } from '../../services/PassThrough'
import {
  ROLE_LABELS, CARD_REPAY_NOTE, NO_ACCOUNT_BORROW_WARNING, nextStep, whoLine, netLines, legView, suggestionRoles,
  reasonText, hasUnplacedBorrowing,
} from '../../services/PassView'
import { formatMoney } from '../../regions'
import { formatDate } from '../../utils/format'

const load = async (recordId) => {
  const [state, matches] = await Promise.all([fetchPass(), listHandMatches()])
  const summary = state.summaries.find(s => s.id === recordId) || null
  const suggestions = []
  for (const role of summary ? suggestionRoles(summary) : []) {
    for (const item of await listLegSuggestions(recordId, role)) suggestions.push({ ...item, role })
  }
  return { ...state, summary, suggestions, matches: matches.filter(m => m.recordId === recordId) }
}

const confirm = (title, message, action, onYes) => Alert.alert(title, message, [
  { text: 'Cancel', style: 'cancel' },
  { text: action, style: 'destructive', onPress: onYes },
])

/** One passing-through record: what is owed, its entries, and what to do next. */
export default function RecordPage({ recordId, onClose }) {
  const styles = usePassStyles()
  const [data, setData] = useState(null)
  const [tick, setTick] = useState(0)
  // null | { kind: 'details' | 'hand' | 'link' | 'edit', ... }
  const [form, setForm] = useState(null)
  const [notYet, setNotYet] = useState(false)
  const reload = useCallback(() => setTick(t => t + 1), [])
  const run = usePassWrite(reload)

  useEffect(() => {
    let alive = true
    load(recordId).then(next => { if (alive) setData(next) }).catch(e => console.error('Could not load the record', e))
    return () => { alive = false }
  }, [recordId, tick])

  const summary = data ? data.summary : null
  if (!summary) {
    return (
      <PageModal title="Money passing through" onClose={onClose}>
        <Text style={styles.text}>{data ? 'This record no longer exists.' : 'Loading'}</Text>
      </PageModal>
    )
  }

  const record = summary.record
  const byId = new Map(data.txs.map(t => [t.id, t]))
  const legs = [...summary.legs].sort((a, b) => a.at - b.at)

  const save = (work, options) => {
    setForm(null)
    return run(work, options)
  }

  const openHand = (role, roles = [role]) => setForm({ kind: 'hand', role, roles })

  const openLink = async (item) => {
    const available = await linkableAmount(item.t.id, item.role)
    if (!(available > 0)) return reload()
    setForm({ kind: 'link', role: item.role, tx: item.t, available })
  }

  const openEdit = (leg) => setForm({
    kind: 'edit', leg,
    available: leg.is_hand ? null : availableToLink(leg.txId, data.legs, data.txs, leg.role, leg.id),
  })

  const askRemove = (leg) => confirm(
    leg.is_hand ? 'Delete this entry?' : 'Unlink this payment?',
    leg.is_hand
      ? 'The entry is removed. If it changed an account balance, that change is undone.'
      : 'The payment stays in your list and counts as it did before.',
    leg.is_hand ? 'Delete' : 'Unlink',
    () => run(() => removeLeg(leg.id)))

  const askWriteOff = () => confirm(
    'Write off this money?',
    `Use this only if you will not get it back. ${formatMoney(summary.personOwes)} will count as your spending, dated today. What you owe the lender stays. You can undo this.`,
    'Write off', () => run(() => writeOff(record.id)))

  const askReplace = (match, leg) => confirm(
    'Same money?',
    `The entry you typed will be replaced by the payment "${match.t.merchant}", so the money is counted once.${leg.mirror_id ? ' The balance change made by your typed entry is removed.' : ''}`,
    'Replace', () => run(() => replaceHandLeg(match.legId, match.t.id)))

  const askDelete = () => confirm(
    'Delete this record?',
    'Linked payments stay and count as they did before. Entries typed by hand are removed, with any account balance changes they made. This cannot be undone.',
    'Delete record', async () => {
      const result = await run(() => deleteRecord(record.id))
      if (result.ok) onClose()
    })

  const dates = [
    record.return_date && `Due back ${formatDate(record.return_date)}${summary.returnSettled ? ' (done)' : ''}`,
    record.repay_date && `Repay by ${formatDate(record.repay_date)}${summary.repaySettled ? ' (done)' : ''}`,
  ].filter(Boolean)

  return (
    <PageModal title={record.title} onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {whoLine(record) ? <Text style={styles.note}>{whoLine(record)}</Text> : null}
        <Figures summary={summary} />
        <Text style={styles.strong} accessibilityLiveRegion="polite">{nextStep(summary)}</Text>
        {dates.map(d => <Text key={d} style={styles.note}>{d}</Text>)}
        {record.lender_card_id ? (
          <Text style={styles.note}>
            {record.in_card_dues === false ? 'The card amount due does not include this money. ' : 'The card amount due includes this money. '}{CARD_REPAY_NOTE}
          </Text>
        ) : null}
        <Button title="Edit details and dates" variant="secondary" onPress={() => setForm({ kind: 'details' })} style={styles.block} />
        {hasUnplacedBorrowing(summary) ? <Text style={styles.warn}>{NO_ACCOUNT_BORROW_WARNING}</Text> : null}

        {data.matches.map(match => {
          const leg = summary.legs.find(l => l.id === match.legId)
          if (!leg) return null
          return (
            <View key={`${match.legId}_${match.t.id}`} style={styles.box}>
              <Text style={styles.strong}>Is this the same money?</Text>
              <Text style={styles.text}>
                You typed {formatMoney(legTotal(leg))} on {formatDate(leg.at)}. A payment of the same amount, {match.t.merchant} on {formatDate(match.t.timestamp)}, is also in your list. Until you answer, both are counted.
              </Text>
              <Button title="Yes, use the payment" variant="primary" onPress={() => askReplace(match, leg)} />
              <Button title="No, not the same" variant="ghost" onPress={() => run(() => rejectHandMatch(match.legId, match.t.id))} />
            </View>
          )
        })}

        {summary.askReturned && !notYet ? (
          <View style={styles.box}>
            <Text style={styles.strong}>Has the money come back?</Text>
            <Text style={styles.text}>You have repaid, but nothing is marked as returned to you.</Text>
            <Button title="Yes, mark it returned" variant="primary" onPress={() => openHand(ROLE.RETURNED)} />
            <Button title="Not yet" variant="ghost" onPress={() => setNotYet(true)} />
          </View>
        ) : null}

        {data.suggestions.length ? (
          <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">Could these belong here?</Text>
            <Text style={styles.note}>Nothing is added until you say so.</Text>
            {data.suggestions.map(item => (
              <View key={`${item.role}_${item.t.id}`} style={styles.card}>
                <View style={styles.row}>
                  <Text style={[styles.strong, styles.grow]}>{item.t.merchant}</Text>
                  <Text style={styles.amount}>{isInRole(item.role) ? '+' : '-'}{formatMoney(item.available)}</Text>
                </View>
                <Text style={styles.note}>{formatDate(item.t.timestamp)}, {reasonText(item.reasons)}. As: {ROLE_LABELS[item.role]}</Text>
                <Button title="Check and add" variant="secondary" onPress={() => openLink(item)} />
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">Entries</Text>
          {!legs.length ? <Text style={styles.note}>No entries yet.</Text> : null}
          {legs.map(leg => {
            const view = legView(leg, byId)
            return (
              <View key={view.id} style={styles.card}>
                <View style={styles.row}>
                  <Text style={[styles.strong, styles.grow]}>{view.title}</Text>
                  <Text style={styles.amount}>{view.amount}</Text>
                </View>
                <Text style={styles.note}>{view.detail}</Text>
                {view.problem ? <Text style={styles.warn}>{view.problem}</Text> : null}
                <View style={styles.actions}>
                  {view.canEdit ? <Button title="Change amounts" variant="secondary" onPress={() => openEdit(leg)} /> : null}
                  <Button title={view.isHand ? 'Delete entry' : 'Unlink'} variant="danger" onPress={() => askRemove(leg)} />
                </View>
              </View>
            )
          })}
          <Button title="Mark returned" variant="secondary" onPress={() => openHand(ROLE.RETURNED)} />
          <Button title="Mark repaid" variant="secondary" onPress={() => openHand(ROLE.REPAID)} />
          <Button title="Add borrowed or passed-on money" variant="secondary" onPress={() => openHand(summary.borrowed > 0 ? ROLE.LENT : ROLE.BORROWED, [ROLE.BORROWED, ROLE.LENT])} />
          <Text style={styles.note}>
            These buttons are for money with no payment in the app. If the payment is already in Activity, open it, tap More, then Not my money.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">Interest and fees</Text>
          {netLines(summary).map(line => <Text key={line} style={styles.text}>{line}</Text>)}
        </View>

        <View style={styles.section}>
          {summary.personOwes > 0 && !(record.written_off > 0) ? <Button title="Write off what they owe" variant="secondary" onPress={askWriteOff} /> : null}
          {record.written_off > 0 ? (
            <>
              <Text style={styles.text}>{formatMoney(summary.writtenOff)} is written off and counted as your spending.</Text>
              <Button title="Undo write-off" variant="secondary" onPress={() => run(() => undoWriteOff(record.id))} />
            </>
          ) : null}
          {summary.closed ? <Button title="Reopen record" variant="secondary" onPress={() => run(() => reopenRecord(record.id))} /> : null}
          {!summary.closed && summary.balanced ? <Button title="Close record" variant="primary" onPress={() => run(() => closeRecord(record.id))} /> : null}
          <Button title="Delete record" variant="danger" onPress={askDelete} />
        </View>
      </ScrollView>

      {form && form.kind === 'details' ? (
        <RecordForm record={record} onClose={() => setForm(null)}
          onSave={(fields, options) => save(() => updateRecord(record.id, fields), options)} />
      ) : null}
      {form && form.kind === 'hand' ? (
        <LegForm title="Add by hand" summary={summary} role={form.role} roles={form.roles} hand onClose={() => setForm(null)}
          onSave={(v) => save(() => addLeg(record.id, v))} />
      ) : null}
      {form && form.kind === 'link' ? (
        <LegForm title="Add this payment" summary={summary} role={form.role} tx={form.tx} available={form.available} saveLabel="Add to record"
          onClose={() => setForm(null)}
          onSave={({ role, principal, extra }) => save(() => addLeg(record.id, { role, principal, extra, transactionId: form.tx.id }))} />
      ) : null}
      {form && form.kind === 'edit' ? (
        <LegForm title="Change amounts" summary={summary} role={form.leg.role} leg={form.leg} available={form.available} onClose={() => setForm(null)}
          onSave={({ principal, extra }) => save(() => updateLeg(form.leg.id, { principal, extra }))} />
      ) : null}
    </PageModal>
  )
}
