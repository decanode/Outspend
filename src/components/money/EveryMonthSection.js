import React, { useState } from 'react'
import { View, Text } from 'react-native'
import { Button } from '../ui'
import { ListRow } from '../kit'
import { useTheme, makeStyles } from '../../theme/ThemeContext'
import { preview } from '../../services/MoneyView'
import { foundText, GROUP, GROUP_CHOICES } from '../../services/RecurringView'
import { formatMoney } from '../../regions'
import { Section, SeeAll, TextButton, useMoneyStyles } from './parts'

const otherGroup = (group) => (group === GROUP.EMI ? GROUP.SUB : GROUP.EMI)

/** One found item: nothing is tracked until Track is tapped. */
const Found = ({ item, onTrack, onDismiss, onMove }) => {
  const styles = useMoneyStyles()
  const { spacing } = useTheme()
  const money = `${formatMoney(item.amount)} ${item.cycle === 'YEARLY' ? 'yearly' : 'monthly'}`
  const other = GROUP_CHOICES[otherGroup(item.group)]
  const button = { marginRight: spacing.sm, marginBottom: spacing.xs }
  return (
    <View style={styles.box}>
      <Text style={styles.strong}>New: {item.merchant}, {money}</Text>
      <Text style={styles.note}>{foundText(item)}</Text>
      <View style={styles.wrap}>
        <Button title="Track" variant="primary" style={button} onPress={() => onTrack(item)} accessibilityLabel={`Track ${item.merchant}, ${money}`} />
        <Button title="Not recurring" variant="ghost" style={button} onPress={() => onDismiss(item)} accessibilityLabel={`${item.merchant} is not recurring`} />
      </View>
      <TextButton title={item.group === GROUP.EMI ? 'Move to subscriptions and bills' : 'Move to EMIs and loans'}
        accessibilityLabel={`Move ${item.merchant} to ${other}`} onPress={() => onMove(item.key, otherGroup(item.group))} />
    </View>
  )
}

const Group = ({ group, onItem, onTrack, onDismiss, onMove }) => {
  const styles = useMoneyStyles()
  const local = useStyles()
  const [all, setAll] = useState(false)
  const found = preview(group.found, all)
  if (!group.rows.length && !group.found.length) return null
  return (
    <View style={styles.block}>
      <View style={local.head}>
        <Text style={local.title} accessibilityRole="header">{group.title}</Text>
        {group.rows.length ? <Text style={styles.strong}>{group.monthlyText}</Text> : null}
      </View>
      {group.yearlyNote ? <Text style={styles.note}>{group.yearlyNote}</Text> : null}
      {group.rows.map(r => (
        <ListRow key={r.id} icon={r.active ? 'repeat-outline' : 'pause-outline'} title={r.name} subtitle={r.subtitle} trailing={r.amountText}
          accessibilityLabel={`${r.name}, ${r.amountText}. ${r.subtitle}. Edit, pause or delete.`} onPress={() => onItem(r.id)} />
      ))}
      {found.shown.map(item => <Found key={item.key} item={item} onTrack={onTrack} onDismiss={onDismiss} onMove={onMove} />)}
      {found.more ? <SeeAll expanded={all} count={group.found.length} what={`found items in ${group.title}`} onPress={() => setAll(!all)} /> : null}
    </View>
  )
}

/** EMIs, subscriptions and regular bills (N16). dismissed: items marked "Not recurring". */
export default function EveryMonthSection({ view, dismissed, using, onItem, onAdd, onTrack, onDismiss, onMove, onRestore, onKeep, onCancel }) {
  const styles = useMoneyStyles()
  const local = useStyles()
  const { spacing } = useTheme()
  const [showDismissed, setShowDismissed] = useState(false)
  const [showCancelled, setShowCancelled] = useState(false)
  const shownCancelled = view.cancelled.filter(c => showCancelled || c.chargedAgain)
  const hidden = view.cancelled.length - view.cancelled.filter(c => c.chargedAgain).length
  const button = { marginRight: spacing.sm, marginBottom: spacing.xs }
  const tracked = view.sections.some(s => s.rows.length)

  return (
    <Section title="Every month" right={view.newText}>
      {tracked ? (
        <View style={local.summary} accessible>
          <Text style={styles.big}>{formatMoney(Math.round(view.total))} a month</Text>
          <Text style={styles.text}>{formatMoney(Math.round(view.yearlyTotal))} a year</Text>
          {view.sections.map(s => <Text key={s.id} style={styles.text}>{s.title}: {s.monthlyText}, {s.yearlyText}</Text>)}
          <Text style={styles.note}>{view.next || 'Nothing is due: every item is paused.'}</Text>
        </View>
      ) : null}
      {view.empty ? (
        <Text style={styles.text}>
          Nothing found yet. The app looks for two or more similar payments to the same name about a month or a year apart.
          An EMI whose message clearly says so is offered after one payment. Nothing is tracked until you say so. You can also
          add one here, or open any payment and mark it.
        </Text>
      ) : null}
      {view.sections.map(s => <Group key={s.id} group={s} onItem={onItem} onTrack={onTrack} onDismiss={onDismiss} onMove={onMove} />)}
      {using ? (
        <View style={styles.box}>
          <Text style={styles.strong}>Still using {using.name}?</Text>
          <View style={styles.wrap}>
            <Button title="Yes" variant="primary" style={button} onPress={() => onKeep(using)} accessibilityLabel={`Yes, still using ${using.name}. Hide this question`} />
            <Button title="Mark cancelled" variant="ghost" style={button} onPress={() => onCancel(using)} accessibilityLabel={`Mark ${using.name} cancelled`} />
          </View>
        </View>
      ) : null}
      {shownCancelled.map(c => (
        <ListRow key={c.id} icon={c.chargedAgain ? 'alert-circle-outline' : 'close-circle-outline'} title={c.name} subtitle={c.subtitle} trailing={c.amountText}
          accessibilityLabel={`${c.name}, cancelled. ${c.subtitle}. Open`} onPress={() => onItem(c.id)} />
      ))}
      {hidden ? (
        <TextButton title={showCancelled ? 'Hide cancelled' : `Cancelled (${hidden})`} onPress={() => setShowCancelled(!showCancelled)} />
      ) : null}
      <Button title="Add an EMI or subscription" onPress={onAdd} style={styles.gap} />
      {dismissed.length ? (
        <>
          <TextButton title={showDismissed ? 'Hide items marked not recurring' : `Marked not recurring (${dismissed.length})`}
            onPress={() => setShowDismissed(!showDismissed)} />
          {showDismissed ? dismissed.map(item => (
            <ListRow key={item.key} title={item.merchant} subtitle={`${formatMoney(item.amount)} ${item.cycle.toLowerCase()}`}
              trailing={<TextButton title="Offer again" accessibilityLabel={`Offer ${item.merchant} again`} onPress={() => onRestore(item)} />} />
          )) : null}
        </>
      ) : null}
    </Section>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  summary: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, backgroundColor: colors.surface, padding: spacing.lg },
  head: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  title: { ...type.bodyLargeBold, color: colors.ink, flexShrink: 1 },
}))
