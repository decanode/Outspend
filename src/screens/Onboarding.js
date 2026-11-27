import React, { useState } from 'react'
import { View, Text, ScrollView, ActivityIndicator, Platform, Linking, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { Button, Chip } from '../components/ui'
import { requestSmsPermission, openAppSettings } from '../services/Permissions'
import { initNotifications } from '../services/NotificationService'
import { updateSettings, DEFAULT_IMPORT_DAYS } from '../services/Settings'
import { importHistory } from '../services/SmsIngest'
import { ensureTrialStarted } from '../services/BillingService'
import { pickBackupFile, restoreEncryptedBackup, photoSummary } from '../services/BackupService'
import { PassphraseSheet } from '../components/SecuritySheets'
import RegionPicker from '../components/RegionPicker'
import HowToCapture from './HowToCapture'
import { pasteAndOffer } from '../components/captureFlow'
import { SHORTCUT_URL } from '../config'
import { applyRegionSettings, getRegion, regionById, currencySymbol } from '../regions'

const RANGES = [[30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '1 year']]

// Gmail receipt sync is deferred, so onboarding has three steps for now.
export default function Onboarding({ onComplete }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const [step, setStep] = useState(1)
  const [smsStatus, setSmsStatus] = useState(null) // granted | denied | blocked
  const [days, setDays] = useState(DEFAULT_IMPORT_DAYS)
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState(null)
  const [restoreText, setRestoreText] = useState(null)
  const [pickRegion, setPickRegion] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [gotShortcut, setGotShortcut] = useState(false)
  const [region, setRegionState] = useState(() => getRegion())

  const askSms = async () => {
    const status = await requestSmsPermission()
    setSmsStatus(status)
    await initNotifications().catch(() => {}) // best effort; reminders are optional
    if (status === 'granted') setStep(3)
  }

  const finish = async () => {
    setImporting(true)
    const startDate = Date.now() - days * 86400000
    await updateSettings({ onboardingStartDate: startDate, isOnboarded: true, region: region.id, currency: region.customCurrency ? region.currency : null })
    await ensureTrialStarted()
    try {
      await importHistory({ onProgress: setProgress })
    } catch (e) {
      console.error('History import failed', e) // user can re-run from Settings
    }
    onComplete()
  }

  if (importing) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.spinner} />
        <Text style={styles.title} accessibilityRole="header">{Platform.OS === 'ios' ? 'Setting up…' : 'Reading your bank messages…'}</Text>
        <Text style={styles.subtitle} accessibilityLiveRegion="polite">
          {progress ? `${progress.created} transactions found from ${progress.scanned} messages` : 'This only takes a moment.'}
        </Text>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        {step === 1 && (
          <>
            <Text style={styles.title} accessibilityRole="header">100% private.</Text>
            <Text style={styles.subtitle}>
              {Platform.OS === 'ios' ? 'We never upload your records. Your iPhone backup may include them.' : 'Your records stay on your phone. We never upload them.'}
            </Text>
            <Text style={styles.note}>
              Country: {region.name} ({currencySymbol(region.currency)} {region.currency})
            </Text>
            <Button title="Change country or currency" variant="ghost" onPress={() => setPickRegion(true)} style={styles.full} />
            <Button title="Next" onPress={() => setStep(2)} style={styles.full} />
            <Button title="Restore from a backup" variant="ghost" style={styles.full}
              onPress={async () => { try { const t = await pickBackupFile(); if (t) setRestoreText(t) } catch { /* picker cancelled or unreadable */ } }} />
          </>
        )}
        {step === 2 && Platform.OS === 'ios' && (
          <>
            <Text style={styles.title} accessibilityRole="header">{gotShortcut ? 'Added it?' : 'Add the shortcut'}</Text>
            <Text style={styles.subtitle}>It sends bank messages to Outspend.</Text>
            {SHORTCUT_URL ? (
              <Button title={gotShortcut ? 'Get it again' : 'Get the shortcut'} variant={gotShortcut ? 'ghost' : 'primary'} style={styles.full}
                onPress={() => Linking.openURL(SHORTCUT_URL).then(() => setGotShortcut(true)).catch(() => setShowHelp(true))} />
            ) : null}
            <Button title={gotShortcut ? 'Continue' : 'Skip'} variant={gotShortcut ? 'primary' : 'ghost'} style={styles.full}
              onPress={async () => { await initNotifications().catch(() => {}); setStep(3) }} />
            <Button title="See the steps" variant="ghost" onPress={() => setShowHelp(true)} style={styles.full} />
          </>
        )}
        {step === 2 && Platform.OS !== 'ios' && (
          <>
            <Text style={styles.title} accessibilityRole="header">Read SMS</Text>
            <Text style={styles.subtitle}>
              Outspend reads bank and UPI alerts to log your expenses automatically. Personal conversations are ignored, and nothing leaves your device.
            </Text>
            {smsStatus && smsStatus !== 'granted' ? (
              <Text style={styles.warn} accessibilityLiveRegion="polite">
                {smsStatus === 'blocked'
                  ? 'SMS access is blocked. Enable it in app settings to log expenses automatically.'
                  : 'Without SMS access, you will need to add expenses by hand.'}
              </Text>
            ) : null}
            <Button title="Allow SMS access" onPress={askSms} style={styles.full} />
            {smsStatus === 'blocked' ? <Button title="Open app settings" variant="ghost" onPress={openAppSettings} style={styles.full} /> : null}
            <Button title="Skip for now" variant="ghost" onPress={() => setStep(3)} style={styles.full} />
          </>
        )}
        {step === 3 && Platform.OS === 'ios' && (
          <>
            <Text style={styles.title} accessibilityRole="header">You are set</Text>
            <Text style={styles.subtitle}>Next, create the automation.</Text>
            <Button title="Create automation" onPress={() => setShowHelp(true)} style={styles.full} />
            <Button title="Paste a message" variant="ghost" onPress={async () => { await finish(); await pasteAndOffer() }} style={styles.full} />
            <Button title="Let's go" variant="ghost" onPress={finish} style={styles.full} />
          </>
        )}
        {step === 3 && Platform.OS !== 'ios' && (
          <>
            <Text style={styles.title} accessibilityRole="header">When to start?</Text>
            <Text style={styles.subtitle}>Choose how far back to read your transaction history. You can change this later in Settings.</Text>
            <View style={styles.chips}>
              {RANGES.map(([d, label]) => <Chip key={d} label={label} selected={days === d} onPress={() => setDays(d)} />)}
            </View>
            <Button title="Let's go" onPress={finish} style={styles.full} />
          </>
        )}
      </ScrollView>
      {showHelp ? <HowToCapture onClose={() => setShowHelp(false)} /> : null}
      <RegionPicker visible={pickRegion} initialRegion={region.id} initialCurrency={region.currency} onClose={() => setPickRegion(false)}
        onSave={async (id, currency) => {
          const next = applyRegionSettings({ region: id, currency, numberStyle: 'AUTO' })
          await updateSettings({ region: id, currency, numberStyle: 'AUTO' })
          setRegionState(next)
          setDays(regionById(id).importDays)
          setPickRegion(false)
        }} />
      {restoreText ? (
        <PassphraseSheet mode="restore" onClose={() => setRestoreText(null)}
          onSubmit={async (pass) => { const c = await restoreEncryptedBackup(restoreText, pass); await ensureTrialStarted(); Alert.alert('Backup restored', `${c.transactions} transactions restored. ${photoSummary(c, 'restored')}`); onComplete() }} />
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  container: { flex: 1, backgroundColor: colors.bg },
  centered: { justifyContent: 'center', padding: spacing.xxl },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.xxl },
  spinner: { marginBottom: spacing.lg },
  title: { ...type.heading, color: colors.ink, marginBottom: spacing.lg, textAlign: 'center' },
  subtitle: { ...type.bodyLarge, color: colors.ink, textAlign: 'center', marginBottom: spacing.xxl },
  note: { ...type.body, color: colors.mute, textAlign: 'center', marginBottom: spacing.sm },
  warn: { ...type.bodyBold, color: colors.alert, textAlign: 'center', marginBottom: spacing.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginBottom: spacing.lg },
  full: { width: '100%', marginBottom: spacing.sm },
}))
