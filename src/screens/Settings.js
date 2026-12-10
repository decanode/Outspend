import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, ScrollView, Alert, ActivityIndicator, Switch, Platform, BackHandler } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { allCategories, UNCATEGORIZED } from '../constants/categories'
import Categories from './Categories'
import TidyPayments from './TidyPayments'
import { exportTransactionsToCSV, exportTransactionsToJSON, exportGroupBillPdf } from '../services/ExportService'
import { getSettings, updateSettings, resetSettings } from '../services/Settings'
import { hasSmsPermission, requestSmsPermission, openAppSettings } from '../services/Permissions'
import { importHistory, importInboxSince } from '../services/SmsIngest'
import { wipeAllData } from '../data/transactions'
import { monthBounds } from '../services/Analytics'
import { applyRegionSettings, getRegion, currencySymbol } from '../regions'
import RegionPicker from '../components/RegionPicker'
import { col } from '../data/util'
import { clearSalarySource } from '../data/payCycle'
import { formatDateTime, formatDate } from '../utils/format'
import { Button, Chip, Sheet } from '../components/ui'
import { ListRow, SegmentedControl } from '../components/kit'
import { PageHeader } from '../components/PageModal'
import { PassphraseSheet } from '../components/SecuritySheets'
import { enableLock, disableLock, authenticate } from '../services/AppLock'
import { createEncryptedBackup, pickBackupFile, restoreEncryptedBackup, photoSummary, deleteAppFiles } from '../services/BackupService'
import MerchantRules from './MerchantRules'
import SkippedMessages from './SkippedMessages'
import HowToCapture from './HowToCapture'
import { loadSkipped, clearSkipped } from '../services/SkippedLog'
import { clearWidget } from '../services/WidgetSync'
import { cancelAllReminders } from '../services/NotificationService'
import { pasteAndOffer } from '../components/captureFlow'
import { clearPendingCaptures, drainPendingCaptures } from '../services/PendingCaptures'
import { describeEntry, NOTHING_RECEIVED } from '../services/CaptureStatus'
import { useApp } from '../AppContext'
import NotificationAccessSheet from '../components/notifications/NotificationAccessSheet'
import useNotificationAccess from '../components/notifications/useNotificationAccess'
import NotificationDebug from './NotificationDebug'
import VoyageSetup from '../components/voyage/VoyageSetup'
import VoyagePlayground from '../components/voyage/VoyagePlayground'
import { clearQueue, clearDebugLog, isDebugBuild } from '../native/NotificationCapture'
import { notificationStatusLine } from '../services/NotificationAccess'

const RANGES = [[30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '1 year']]

// Sub-pages: title, and the page Back returns to (null = the main list).
const PAGES = {
  capture: { title: 'Capture', parent: null },
  money: { title: 'Money', parent: null },
  appearance: { title: 'Appearance', parent: null },
  alerts: { title: 'Alerts', parent: null },
  security: { title: 'Privacy and security', parent: null },
  privacy: { title: 'Privacy', parent: 'security' },
  backup: { title: 'Backup and export', parent: null },
}

const THEME_OPTIONS = [{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]

// Only statements that hold for this build. The internet permission is still declared (ISSUES.md I-7).
const WHERE_FACT = ['Where your data is', 'Your payments, accounts and receipt photos are kept in this app’s storage on this phone. There is no Outspend account to sign in to.']
const FILES_FACT = ['Files you share', 'Exports, reports and backups go where you send them from the share sheet. Backups are encrypted with your passphrase. CSV, JSON and PDF files are not encrypted.']
const PRIVACY_FACTS = Platform.OS === 'ios' ? [
  WHERE_FACT,
  ['Bank messages', 'Outspend cannot read your messages. It only gets the ones you paste or share, or that your own Shortcuts automation passes to it. They are read and sorted on this phone. Messages waiting from the automation are kept in a file on this phone until Outspend adds them. The clipboard is read only when you tap Paste.'],
  FILES_FACT,
  ['Phone backups', 'Outspend does not keep its data out of iPhone backups. If you back up this iPhone to iCloud or a computer, the backup can include it.'],
] : [
  WHERE_FACT,
  ['Bank messages and voice', 'Bank messages are read and sorted on this phone. Voice entry only starts when your phone can recognise speech on the device.'],
  ['Internet permission', 'The Android app still declares the internet permission, so your phone does not block Outspend from going online. We found no web requests in the app’s own screens or logic, but your phone does not enforce that. Subscriptions are handled by Google Play.'],
  FILES_FACT,
  ['Phone backups', 'Outspend is set to stay out of Android’s automatic app backup.'],
]

const NavRow = ({ icon, title, subtitle, onPress, danger, divider }) => {
  const { colors } = useTheme()
  return (
    <ListRow icon={icon} iconColor={danger ? colors.alert : undefined} title={title} subtitle={subtitle} onPress={onPress} divider={divider}
      trailing={<Ionicons name="chevron-forward" size={20} color={colors.mute} />} />
  )
}

const SwitchRow = ({ title, hint, value, onValueChange }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onValueChange} accessibilityLabel={title}
        trackColor={{ true: colors.primary, false: colors.line }} thumbColor={value ? colors.onPrimary : colors.mute} />
    </View>
  )
}

export default function Settings({ navigation }) {
  const { access, restartOnboarding, bumpPrefs } = useApp()
  const styles = useStyles()
  const { colors, preference, setPreference } = useTheme()
  const insets = useSafeAreaInsets()
  const [page, setPage] = useState(null) // key of PAGES, or null for the main list
  const [settings, setSettings] = useState(null)
  const [smsOk, setSmsOk] = useState(false)
  const [busy, setBusy] = useState(null)
  const [showRules, setShowRules] = useState(false)
  const [tool, setTool] = useState(null) // 'categories' | 'tidy'
  const [showBill, setShowBill] = useState(false)
  const [showRange, setShowRange] = useState(false)
  const [billRange, setBillRange] = useState('MONTH')
  const [billCats, setBillCats] = useState([])
  const [passSheet, setPassSheet] = useState(null) // 'create' | 'restore'
  const [restoreText, setRestoreText] = useState(null)
  const [pickRegion, setPickRegion] = useState(false)
  const [hasData, setHasData] = useState(false)
  const [showSkipped, setShowSkipped] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const ios = Platform.OS === 'ios'
  const [skippedCount, setSkippedCount] = useState(0)
  const notif = useNotificationAccess()
  const [showNotif, setShowNotif] = useState(false)
  const [showNotifDebug, setShowNotifDebug] = useState(false)
  const [showPlayground, setShowPlayground] = useState(false)
  const [showVoyage, setShowVoyage] = useState(false)
  const [debugBuild, setDebugBuild] = useState(false)
  useEffect(() => { isDebugBuild().then(setDebugBuild) }, [])

  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick(t => t + 1), [])
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [s, ok, n, skipped] = await Promise.all([getSettings(), hasSmsPermission(), col('transactions').query().fetchCount(), loadSkipped()])
      if (alive) { setSettings(s); setSmsOk(ok); setHasData(n > 0); setSkippedCount(skipped.entries.length) }
    })()
    return () => { alive = false }
  }, [tick])

  // Android Back closes a sub-page first; on the main list the tabs handle it.
  const goBack = useCallback(() => setPage(current => (current ? PAGES[current].parent : null)), [])
  useFocusEffect(useCallback(() => {
    if (!page) return undefined
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true })
    return () => sub.remove()
  }, [page, goBack]))
  // Leaving Settings starts it at the main list next time.
  useEffect(() => navigation.addListener('blur', () => setPage(null)), [navigation])

  const run = async (label, job) => {
    setBusy(label)
    try { return await job() } catch (e) { console.error(e); Alert.alert('Something went wrong', String(e.message || e)) } finally { setBusy(null); reload() }
  }

  const resync = () => run('Syncing', async () => {
    if (!(await hasSmsPermission()) && (await requestSmsPermission()) !== 'granted') {
      return Alert.alert('SMS access needed', 'Allow SMS access to sync bank messages.', [{ text: 'Open settings', onPress: openAppSettings }, { text: 'Cancel' }])
    }
    const s = await getSettings()
    const r = await importInboxSince(s.onboardingStartDate || Date.now() - 90 * 86400000)
    await updateSettings({ lastAuditAt: Date.now() })
    Alert.alert('Sync complete', `${r.created} new, ${r.merged} matched to your entries.`)
  })

  const checkCapture = () => run('Checking', async () => {
    await drainPendingCaptures()
    const last = (await getSettings()).captureLog?.[0]
    Alert.alert(
      last ? `Last message, ${formatDateTime(last.at)}` : 'Nothing received',
      last ? describeEntry(last) : NOTHING_RECEIVED
    )
  })

  const changeStart = (days) => {
    setShowRange(false)
    run('Importing', async () => {
      await updateSettings({ onboardingStartDate: Date.now() - days * 86400000 })
      const r = await importHistory()
      Alert.alert('History imported', `${r.created} new transactions found.`)
    })
  }

  const exportBill = () => run('Exporting', async () => {
    const now = new Date()
    const { start: monthStart, end: monthEnd } = monthBounds(now.getFullYear(), now.getMonth())
    const range = billRange === 'MONTH' ? { start: monthStart, end: monthEnd, label: 'This month' }
      : billRange === '30D' ? { start: Date.now() - 30 * 86400000, end: Date.now() + 1, label: 'Last 30 days' }
      : { start: 0, end: Date.now() + 1, label: 'All time' }
    const res = await exportGroupBillPdf({
      start: range.start, end: range.end, categories: billCats.length ? billCats : null, rangeLabel: range.label,
    })
    setShowBill(false)
    if (!res.count) Alert.alert('Nothing to export', 'No expenses match that range and those categories.')
  })

  const deleteEverything = async () => {
    // iPhone: queued bank messages go first, so none can be added while the rest is erased.
    const queued = await clearPendingCaptures()
    await wipeAllData()
    // A reminder already scheduled would still name a deleted subscription. Never throws.
    await cancelAllReminders()
    // The database is already empty, so a file that will not delete must not stop the reset.
    let left
    try { left = (await deleteAppFiles()).length > 0 } catch (e) { console.error('Could not delete app files', e); left = true }
    if (left || queued.length) {
      Alert.alert('Some files were not deleted', 'Your records are erased, but some photos or temporary files remain. To remove them, clear Outspend’s storage in your phone’s settings.')
    }
    await resetSettings()
    // After the reset: an incoming SMS is now ignored, so nothing can write these again.
    await clearSkipped()
    await clearWidget()
    await clearPendingCaptures() // anything the iPhone action queued while this ran
    await clearQueue() // payment notifications read but not yet saved
    await clearDebugLog()
    await restartOnboarding()
  }

  const wipe = async () => {
    if (settings && settings.lockEnabled) {
      const r = await authenticate('Confirm to delete all data')
      if (!r.ok && !r.unenforceable) return
    }
    Alert.alert('Delete all data?', 'Every transaction, account, card, rule, subscription and receipt photo in the app will be erased.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Continue', style: 'destructive', onPress: () =>
          Alert.alert('Are you absolutely sure?', 'This cannot be undone. Export your data first if you may need it.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete everything', style: 'destructive', onPress: () => run('Deleting', deleteEverything) },
          ]),
      },
    ])
  }

  const toggle = async (key, value) => {
    setSettings(await updateSettings({ [key]: value }))
  }

  const toggleLock = async (on) => {
    if (on) {
      const r = await enableLock()
      if (r === 'no_device_lock') {
        Alert.alert('Set a screen lock first', `Outspend uses your phone's own screen lock. Set ${ios ? 'a passcode, Face ID or Touch ID' : 'a PIN, pattern, password or fingerprint'} in your phone's Settings, then turn this on.`)
      }
    } else if (!(await disableLock())) {
      Alert.alert('Still locked', 'Confirm with your phone lock to turn the app lock off.')
    }
    reload()
  }

  const applyPrefs = async (patch) => {
    const next = await updateSettings(patch)
    applyRegionSettings({ region: next.region || getRegion().id, currency: next.currency, numberStyle: next.numberStyle })
    setSettings(next)
    bumpPrefs()
  }
  const changeNumberStyle = (style) => applyPrefs({ numberStyle: style })
  const changeRegion = async (id, currency) => {
    setPickRegion(false)
    await applyPrefs({ region: id, currency })
  }

  const startRestore = () =>
    Alert.alert('Restore from backup?', 'This replaces everything currently in the app with the backup.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Choose file', onPress: async () => {
          try {
            const text = await pickBackupFile()
            if (text) { setRestoreText(text); setPassSheet('restore') }
          } catch { Alert.alert('Could not read that file', 'Pick the .outspend backup file.') }
        } },
    ])

  const subscription = access.status === 'subscribed' ? 'Subscribed'
    : access.status === 'trial' ? `Free trial (${access.trialDaysLeft} day${access.trialDaysLeft === 1 ? '' : 's'} left)`
    : 'Trial ended'

  const region = getRegion()
  const regionLabel = `${region.name} (${currencySymbol(region.currency)} ${region.currency})`
  const lockOn = !!(settings && settings.lockEnabled)

  const pages = {
    capture: () => (
      <>
        {ios ? null : (
          <View style={styles.block}>
            <Text style={styles.hint}>SMS access: {smsOk ? 'allowed' : 'not allowed (tap Sync to grant)'}</Text>
            <Text style={styles.hint}>Last daily audit: {settings && settings.lastAuditAt ? formatDateTime(settings.lastAuditAt) : 'never'}</Text>
            <Text style={styles.hint}>History starts: {settings && settings.onboardingStartDate ? formatDate(settings.onboardingStartDate) : 'not set'}</Text>
          </View>
        )}
        {ios ? (
          <>
            <NavRow icon="clipboard-outline" title="Paste a bank message" subtitle="Copy it in Messages first" onPress={pasteAndOffer} />
            <NavRow icon="help-circle-outline" title="How to add bank messages" onPress={() => setShowHelp(true)} />
            <NavRow icon="pulse-outline" title="Check automatic capture" subtitle="See what arrived last" onPress={checkCapture} />
          </>
        ) : <NavRow icon="sync-outline" title="Sync SMS now" onPress={resync} />}
        {notif.available ? (
          <NavRow icon="notifications-outline" title="Payment notifications" subtitle={notificationStatusLine(notif)} onPress={() => setShowNotif(true)} />
        ) : null}
        {notif.available && debugBuild ? <NavRow icon="bug-outline" title="Notification samples (developer)" onPress={() => setShowNotifDebug(true)} /> : null}
        {debugBuild ? <NavRow icon="boat-outline" title="Voyage playground (developer)" onPress={() => setShowPlayground(true)} /> : null}
        {ios ? null : <NavRow icon="calendar-outline" title="Change history start date" onPress={() => setShowRange(true)} />}
        <NavRow icon="pricetags-outline" title="Manage merchant rules" onPress={() => setShowRules(true)} />
        <NavRow icon="mail-unread-outline" title={skippedCount > 0 ? `Review skipped messages (${skippedCount})` : 'Review skipped messages'} onPress={() => setShowSkipped(true)} />
      </>
    ),
    money: () => (
      <>
        <NavRow icon="boat-outline" title="Voyage set-up" subtitle="Budget, take-home pay, loans and what you own" onPress={() => setShowVoyage(true)} />
        <View style={styles.block}>
          <Text style={styles.rowTitle}>Pay cycle</Text>
          {settings && settings.salarySource ? (
            <>
              <Text style={styles.hint}>Spending periods start on the day your salary from {settings.salarySource.merchant} arrives, so income and spending line up.</Text>
              <Button title="Go back to calendar months" variant="ghost" style={styles.inlineButton}
                onPress={async () => { await clearSalarySource(); reload(); bumpPrefs() }} />
            </>
          ) : (
            <>
              <Text style={styles.hint}>Using calendar months. When a recurring salary is detected, Today asks you to confirm it.</Text>
              {settings && (settings.salaryDismissed || []).length > 0 ? (
                <Button title="Ask me about salary again" variant="ghost" style={styles.inlineButton}
                  onPress={async () => { await updateSettings({ salaryDismissed: [] }); reload(); bumpPrefs() }} />
              ) : null}
            </>
          )}
        </View>
        <NavRow icon="earth-outline" title="Change country or currency" subtitle={regionLabel} onPress={() => setPickRegion(true)} />
        <Text style={styles.hint}>Sets your currency, date format and how bank messages are read.</Text>
        <Text style={styles.section} accessibilityRole="header">Number format</Text>
        <View style={styles.chips}>
          <Chip label="Follow country" selected={!settings || !settings.numberStyle || settings.numberStyle === 'AUTO'} onPress={() => changeNumberStyle('AUTO')} />
          <Chip label="12,34,567 (lakh)" selected={!!settings && settings.numberStyle === 'IN'} onPress={() => changeNumberStyle('IN')} />
          <Chip label="1,234,567" selected={!!settings && settings.numberStyle === 'INTL'} onPress={() => changeNumberStyle('INTL')} />
        </View>
      </>
    ),
    appearance: () => (
      <>
        <Text style={styles.section} accessibilityRole="header">Theme</Text>
        <SegmentedControl options={THEME_OPTIONS} value={preference} onChange={setPreference} accessibilityLabel="Theme" />
        <Text style={styles.hint}>System follows your phone’s light or dark setting.</Text>
        <SwitchRow title="Vibration" hint="A light tap after saving, sorting, deleting or settling."
          value={!settings || settings.haptics !== false} onValueChange={(v) => toggle('haptics', v)} />
      </>
    ),
    alerts: () => (
      <>
        <SwitchRow title="Unusual spend and duplicate charges" hint="A notification when a payment is far above normal, or charged twice."
          value={!settings || settings.alertsAnomaly !== false} onValueChange={(v) => toggle('alertsAnomaly', v)} />
        <SwitchRow title="Budget alerts" hint="At 80% and 100% of a monthly budget."
          value={!settings || settings.alertsBudget !== false} onValueChange={(v) => toggle('alertsBudget', v)} />
      </>
    ),
    security: () => (
      <>
        <SwitchRow title="Lock the app" value={lockOn} onValueChange={toggleLock}
          hint={`Uses your phone’s ${ios ? 'Face ID, Touch ID or passcode' : 'fingerprint, face or screen lock (PIN, pattern, password)'}. Nothing new to remember. Asked when you open the app or return after 30 seconds.`} />
        <NavRow icon="shield-checkmark-outline" title="Privacy" subtitle="What stays on this phone, and what to know" onPress={() => setPage('privacy')} />
      </>
    ),
    privacy: () => PRIVACY_FACTS.map(([title, text]) => (
      <View key={title} style={styles.block}>
        <Text style={styles.rowTitle} accessibilityRole="header">{title}</Text>
        <Text style={styles.body}>{text}</Text>
      </View>
    )),
    backup: () => (
      <>
        <Text style={styles.section} accessibilityRole="header">Backup</Text>
        <Text style={styles.hint}>Outspend has no cloud backup. Save an encrypted copy yourself before changing phones.</Text>
        <NavRow icon="lock-closed-outline" title="Create encrypted backup" onPress={() => setPassSheet('create')} />
        <NavRow icon="refresh-outline" title="Restore from backup" onPress={startRestore} />
        <Text style={styles.section} accessibilityRole="header">Export</Text>
        <NavRow icon="document-text-outline" title="Export data to CSV" onPress={() => run('Exporting', exportTransactionsToCSV)} />
        <NavRow icon="code-slash-outline" title="Export data to JSON" onPress={() => run('Exporting', exportTransactionsToJSON)} />
        <NavRow icon="receipt-outline" title="Export group bill (PDF)" onPress={() => setShowBill(true)} />
      </>
    ),
  }

  const main = () => (
    <>
      <ListRow icon="card-outline" title="Plan" subtitle={subscription} />
      <NavRow icon="chatbubble-outline" title="Capture" subtitle={ios ? 'Bank messages, skipped messages, merchant rules' : 'SMS sync, history, skipped messages, merchant rules'} onPress={() => setPage('capture')} />
      <NavRow icon="cash-outline" title="Money" subtitle="Pay cycle, country, currency, number format" onPress={() => setPage('money')} />
      <NavRow icon="grid-outline" title="Categories" subtitle="Add, rename, hide or delete" onPress={() => setTool('categories')} />
      <NavRow icon="sparkles-outline" title="Tidy old payments" subtitle="Review suggested categories for saved payments" onPress={() => setTool('tidy')} />
      <NavRow icon="color-palette-outline" title="Appearance" subtitle="Theme, vibration" onPress={() => setPage('appearance')} />
      <NavRow icon="notifications-outline" title="Alerts" subtitle="Unusual spend, duplicates, budgets" onPress={() => setPage('alerts')} />
      <NavRow icon="lock-closed-outline" title="Privacy and security" subtitle="App lock, privacy" onPress={() => setPage('security')} />
      <NavRow icon="archive-outline" title="Backup and export" subtitle="Backup, restore, CSV, JSON, group bill" onPress={() => setPage('backup')} divider={false} />
      <View style={styles.separate}>
        <NavRow icon="trash-outline" title="Delete all data" subtitle="Erases the app’s records. Asks twice first." danger onPress={wipe} divider={false} />
      </View>
    </>
  )

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <PageHeader title={page ? PAGES[page].title : 'Settings'} onBack={page ? goBack : null} />
      {busy ? (
        <View style={styles.busy} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.body}>{busy}…</Text>
        </View>
      ) : null}
      <ScrollView key={page || 'main'} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {page ? pages[page]() : main()}
      </ScrollView>

      <Sheet visible={showRange} onClose={() => setShowRange(false)} title="Import how far back?">
        <View style={styles.chips}>
          {RANGES.map(([d, l]) => <Chip key={d} label={l} onPress={() => changeStart(d)} />)}
        </View>
        <Text style={styles.hint}>Messages already imported are never duplicated.</Text>
      </Sheet>

      <Sheet visible={showBill} onClose={() => setShowBill(false)} title="Group bill (PDF)">
        <Text style={styles.hint}>Period</Text>
        <View style={styles.chips}>
          {[['MONTH', 'This month'], ['30D', 'Last 30 days'], ['ALL', 'All time']].map(([k, l]) => (
            <Chip key={k} label={l} selected={billRange === k} onPress={() => setBillRange(k)} />
          ))}
        </View>
        <Text style={styles.hint}>Categories (none selected = all)</Text>
        <View style={styles.chips}>
          {[...allCategories(), { value: UNCATEGORIZED, label: UNCATEGORIZED }].map(({ value: c, label }) => (
            <Chip key={c} label={label}selected={billCats.includes(c)} onPress={() => setBillCats(billCats.includes(c) ? billCats.filter(x => x !== c) : [...billCats, c])} />
          ))}
        </View>
        <Button title="Create PDF" onPress={exportBill} />
      </Sheet>

      {tool === 'categories' ? <Categories onClose={() => setTool(null)} /> : null}
      {tool === 'tidy' ? <TidyPayments onClose={() => setTool(null)} /> : null}

      <RegionPicker visible={pickRegion} title="Country & currency" initialRegion={region.id} initialCurrency={region.currency}
        warning={hasData ? 'Existing amounts keep their numbers and will be shown in the new currency; nothing is converted. Messages in another currency stay out of your totals.' : null}
        onClose={() => setPickRegion(false)} onSave={changeRegion} />
      {passSheet === 'create' ? (
        <PassphraseSheet mode="create" onClose={() => setPassSheet(null)}
          // Queued iPhone messages are added first, so the backup has them.
          onSubmit={async (pass) => { await drainPendingCaptures(); const c = await createEncryptedBackup(pass);setPassSheet(null); Alert.alert('Backup created', `${c.transactions} transactions saved. ${photoSummary(c)} Keep the file and your passphrase safe.`) }} />
      ) : null}
      {passSheet === 'restore' ? (
        <PassphraseSheet mode="restore" onClose={() => { setPassSheet(null); setRestoreText(null) }}
          onSubmit={async (pass) => {
            const c = await restoreEncryptedBackup(restoreText, pass)
            setPassSheet(null); setRestoreText(null); reload(); bumpPrefs()
            Alert.alert('Backup restored', `${c.transactions} transactions, ${c.accounts} accounts and your budgets, goals and rules are back. ${photoSummary(c, 'restored')}`)
          }} />
      ) : null}

      {showHelp ? <HowToCapture onClose={() => setShowHelp(false)} /> : null}
      {showNotif ? <NotificationAccessSheet enabled={notif.enabled} onClose={() => { setShowNotif(false); notif.refresh() }} /> : null}
      {showVoyage ? <VoyageSetup onClose={() => { setShowVoyage(false); reload() }} /> : null}
      {showNotifDebug ? <NotificationDebug onClose={() => setShowNotifDebug(false)} /> : null}
      {showPlayground ? <VoyagePlayground onClose={() => setShowPlayground(false)} /> : null}
      {showSkipped ? <SkippedMessages onClose={() => setShowSkipped(false)} onChanged={reload} /> : null}
      {showRules ? <MerchantRules onClose={() => setShowRules(false)} /> : null}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  content: { paddingBottom: spacing.xxxl },
  section: { ...type.title, color: colors.ink, marginTop: spacing.xl, marginBottom: spacing.sm },
  block: { paddingVertical: spacing.md },
  rowTitle: { ...type.bodyLargeBold, color: colors.ink },
  body: { ...type.bodyLarge, color: colors.ink, marginTop: spacing.xs },
  hint: { ...type.body, color: colors.mute, marginTop: spacing.xs, marginBottom: spacing.xs },
  inlineButton: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: spacing.sm },
  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.md,
    borderBottomWidth: 1, borderBottomColor: colors.line,
  },
  switchText: { flex: 1 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  separate: { marginTop: spacing.xxxl, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line },
}))
