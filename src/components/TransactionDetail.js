import React, { useState } from 'react'
import { View, Text, Image, Modal, Alert, TouchableOpacity } from 'react-native'
import withObservables from '@nozbe/with-observables'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Sheet, Button } from './ui'
import { ListRow } from './kit'
import TransactionForm from './TransactionForm'
import CategoryPicker from './CategoryPicker'
import SplitSheet from './SplitSheet'
import CameraVault from '../screens/CameraVault'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { formatMoney, isTransfer } from '../services/Analytics'
import { isCashMove } from '../services/CashPocket'
import { homeCurrency } from '../regions'
import { formatDateTime, SOURCE_LABELS } from '../utils/format'
import { updateTransaction, attachReceipt } from '../data/transactions'
import { setTransferFlag } from '../data/transfers'
import { createRule } from '../data/rules'
import { afterChange } from '../services/PostChange'
import { suggestPattern } from '../services/RuleEngine'

const TYPE_LABELS = { DEBIT: 'Spent', CREDIT: 'Received', REFUND: 'Refund' }

const changed = () => { afterChange().catch(() => {}) }

const Row = ({ label, value }) => {
  const styles = useStyles()
  return value ? (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  ) : null
}

const Action = ({ icon, title, onPress }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <TouchableOpacity style={styles.action} onPress={onPress} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={colors.primary} />
      <Text style={styles.actionText}>{title}</Text>
    </TouchableOpacity>
  )
}

function TransactionDetail({ transaction: tx, onClose, onDelete }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const [camera, setCamera] = useState(false)
  const [fullImage, setFullImage] = useState(false)
  const [splitting, setSplitting] = useState(false)
  const [more, setMore] = useState(false)

  const income = tx.type === 'CREDIT' || tx.type === 'REFUND'
  const hasShare = tx.my_share !== null && tx.my_share !== undefined
  const transfer = isTransfer(tx)
  const cashMove = isCashMove(tx)

  let transferNote = null
  if (cashMove) transferNote = 'Cash moved to your pocket. Not counted as spending.'
  else if (transfer) transferNote = tx.transfer === 'USER' ? 'Transfer (you marked it). Not counted as spending.' : 'Transfer (detected). Not counted as spending.'

  const saveEdit = async (values) => {
    await updateTransaction(tx, { ...values, needs_review: false })
    setEditing(false)
    changed()
  }

  const chooseCategory = async (category, applyAll) => {
    setPicking(false)
    if (applyAll) {
      const pattern = suggestPattern(tx) || tx.merchant
      const { updated } = await createRule({ pattern, mapped_merchant: tx.merchant, category })
      Alert.alert('Rule saved', `${updated} transaction${updated === 1 ? '' : 's'} updated.`)
    } else {
      await updateTransaction(tx, { category })
    }
    changed()
  }

  return (
    <Sheet visible onClose={onClose} title={tx.merchant}>
      <Text style={[styles.amount, income && styles.income]}>
        {income ? '+' : '-'}{formatMoney(tx.amount, tx.currency)}
      </Text>
      <Text style={styles.category}>{tx.category || 'Uncategorised'}</Text>
      <Text style={styles.when}>{formatDateTime(tx.timestamp)}</Text>
      {tx.currency && tx.currency !== homeCurrency()
        ? <Text style={styles.notice}>In {tx.currency}: not counted in your {homeCurrency()} totals.</Text> : null}
      {transferNote ? <Text style={styles.notice}>{transferNote}</Text> : null}

      <View style={styles.actions}>
        <Action icon="create-outline" title="Edit" onPress={() => setEditing(true)} />
        <Action icon="pricetag-outline" title="Category" onPress={() => setPicking(true)} />
        {/* A cash withdrawal is not spending, so it cannot be split. */}
        {tx.type === 'DEBIT' && !cashMove
          ? <Action icon="people-outline" title={hasShare ? 'Edit split' : 'Split'} onPress={() => setSplitting(true)} /> : null}
      </View>

      <Row label="Your share" value={hasShare ? formatMoney(tx.my_share, tx.currency) : null} />
      <Row label="Item" value={tx.notes} />
      <Row label="Tags" value={tx.tags ? tx.tags.split(',').map(t => `#${t}`).join(' ') : null} />

      <TouchableOpacity style={styles.more} onPress={() => setMore(!more)} accessibilityRole="button" accessibilityState={{ expanded: more }}>
        <Text style={styles.moreText}>{more ? 'Less' : 'More'}</Text>
        <Ionicons name={more ? 'chevron-up-outline' : 'chevron-down-outline'} size={20} color={colors.ink} />
      </TouchableOpacity>

      {more ? (
        <View>
          <ListRow icon="swap-horizontal-outline"
            title={transfer ? 'Not a transfer: count it' : 'Mark as transfer (not spending)'}
            onPress={async () => { await setTransferFlag(tx, !transfer); changed() }} />
          {tx.receipt_path ? (
            <TouchableOpacity style={styles.receipt} onPress={() => setFullImage(true)} accessibilityRole="button" accessibilityLabel="View receipt">
              <Image source={{ uri: tx.receipt_path }} style={styles.thumb} />
              <Text style={styles.link}>View receipt</Text>
            </TouchableOpacity>
          ) : null}
          <ListRow icon="camera-outline" title={tx.receipt_path ? 'Replace receipt' : 'Attach receipt'} onPress={() => setCamera(true)} />
          <ListRow icon="trash-outline" iconColor={colors.alert} title="Delete" accessibilityLabel="Delete payment"
            onPress={() => { onDelete(tx); onClose() }} />

          <Row label="Type" value={TYPE_LABELS[tx.type] || tx.type} />
          <Row label="Source" value={SOURCE_LABELS[tx.source] || tx.source} />
          <Row label="Payment mode" value={tx.payment_mode} />
          <Row label="Account / card" value={tx.last4 ? `••${tx.last4}` : null} />
          {tx.raw_text ? (
            <View style={styles.raw}>
              <Text style={styles.label}>Original message</Text>
              <Text style={styles.rawText} selectable>{tx.raw_text}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <Button title="Close" variant="ghost" onPress={onClose} style={styles.close} />

      <TransactionForm visible={editing} onClose={() => setEditing(false)} onSave={saveEdit} initial={tx} title="Edit transaction" />
      {splitting ? <SplitSheet transaction={tx} onClose={() => setSplitting(false)} onChanged={changed} /> : null}
      <CategoryPicker visible={picking} onClose={() => setPicking(false)} onSelect={chooseCategory} current={tx.category} merchant={tx.merchant} />
      <Modal visible={camera} animationType="slide" onRequestClose={() => setCamera(false)}>
        <CameraVault onClose={() => setCamera(false)} onImageCaptured={(path) => attachReceipt(tx, path)} />
      </Modal>
      <Modal visible={fullImage} onRequestClose={() => setFullImage(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={[styles.full, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <Image source={{ uri: tx.receipt_path }} style={styles.fullImage} resizeMode="contain" accessibilityLabel="Receipt photo" />
          <Button title="Close" onPress={() => setFullImage(false)} style={styles.fullClose} />
        </View>
      </Modal>
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  amount: { ...type.display, color: colors.ink, textAlign: 'center', fontVariant: ['tabular-nums'] },
  income: { color: colors.good },
  category: { ...type.bodyLargeBold, color: colors.ink, textAlign: 'center' },
  when: { ...type.body, color: colors.mute, textAlign: 'center' },
  notice: { ...type.caption, color: colors.mute, textAlign: 'center', marginTop: spacing.xs },
  actions: { flexDirection: 'row', gap: spacing.sm, marginVertical: spacing.lg },
  action: { flex: 1, minHeight: 64, borderRadius: radius.lg, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, padding: spacing.sm },
  actionText: { ...type.bodyBold, color: colors.ink, textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg, paddingVertical: spacing.sm },
  label: { ...type.caption, color: colors.mute },
  value: { ...type.body, color: colors.ink, flexShrink: 1, textAlign: 'right' },
  more: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  moreText: { ...type.bodyBold, color: colors.ink },
  receipt: { alignSelf: 'flex-start', paddingVertical: spacing.sm, gap: spacing.xs },
  thumb: { width: 120, height: 160, borderRadius: radius.sm },
  link: { ...type.bodyBold, color: colors.primary },
  raw: { marginTop: spacing.sm, padding: spacing.md, borderRadius: radius.sm, backgroundColor: colors.soft },
  rawText: { ...type.caption, color: colors.ink, marginTop: spacing.xs },
  close: { marginTop: spacing.sm },
  full: { flex: 1, backgroundColor: colors.bg },
  fullImage: { flex: 1 },
  fullClose: { margin: spacing.lg },
}))

// Observe the single record so edits made inside the sheet re-render it live.
export default withObservables(['transaction'], ({ transaction }) => ({ transaction: transaction.observe() }))(TransactionDetail)
