import React, { useEffect, useState } from 'react'
import { View, Text, ScrollView, Alert, ActivityIndicator, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { exportTransactionsToCSV } from '../services/ExportService'
import { loadOffer, subscribe, restore, startPurchaseListeners } from '../services/BillingService'
import { Button } from '../components/ui'
import { useApp } from '../AppContext'

export default function Paywall() {
  const { refreshAccess } = useApp()
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const [offer, setOffer] = useState({ price: null, offerToken: null })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    loadOffer().then(setOffer)
    return startPurchaseListeners({
      onPurchased: async () => { setBusy(false); await refreshAccess() },
      onError: (err) => { setBusy(false); Alert.alert('Purchase failed', (err && err.message) || 'Please try again.') },
    })
  }, [refreshAccess])

  const handleSubscribe = async () => {
    setBusy(true)
    try {
      await subscribe(offer.offerToken)
      // The result arrives through the purchase listener.
    } catch (err) {
      setBusy(false)
      Alert.alert('Could not start purchase', (err && err.message) || 'Please try again.')
    }
  }

  const handleRestore = async () => {
    setBusy(true)
    try {
      const access = await restore()
      if (!access.hasAccess || access.status !== 'subscribed') Alert.alert('Nothing to restore', 'No active subscription was found for this store account.')
      await refreshAccess()
    } catch {
      Alert.alert('Restore failed', 'Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const handleExport = async () => {
    try {
      await exportTransactionsToCSV()
    } catch {
      Alert.alert('Error', 'Could not export data.')
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.title} accessibilityRole="header">Total financial clarity.{'\n'}Zero data tracking.</Text>
        <Text style={styles.subtitle}>
          Your trial has ended. To keep your data strictly on your device, subscribe{offer.price ? ` for ${offer.price}` : ''}.
        </Text>
        {busy ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
        <Button title={`Subscribe via ${Platform.OS === 'ios' ? 'the App Store' : 'Google Play'}`} onPress={handleSubscribe} disabled={busy} style={styles.full} />
        <Button title="Restore purchase" variant="ghost" onPress={handleRestore} disabled={busy} style={styles.full} />
        <Button title="Export data & exit" variant="ghost" onPress={handleExport} style={styles.full} />
        <Text style={styles.note}>Your data stays on this device and is never deleted if you do not subscribe.</Text>
      </ScrollView>
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.xxl },
  title: { ...type.heading, color: colors.ink, textAlign: 'center', marginBottom: spacing.lg },
  subtitle: { ...type.bodyLarge, color: colors.ink, textAlign: 'center', marginBottom: spacing.xxl },
  spinner: { marginBottom: spacing.lg },
  full: { width: '100%', marginBottom: spacing.sm },
  note: { ...type.body, color: colors.mute, textAlign: 'center', marginTop: spacing.sm },
}))
