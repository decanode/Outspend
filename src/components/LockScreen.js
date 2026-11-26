import React, { useCallback, useEffect, useState } from 'react'
import { View, Text } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { Button } from './ui'
import { authenticate } from '../services/AppLock'

/** Shown while the app is locked. The system prompt does the checking (fingerprint, face, or the phone's PIN/pattern). */
export default function LockScreen({ onUnlock }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const handle = useCallback((r) => {
    setBusy(false)
    if (r.ok || r.unenforceable) return onUnlock() // no screen lock on this phone: nothing to enforce
    if (r.error !== 'user_cancel' && r.error !== 'system_cancel' && r.error !== 'app_cancel') setMessage('Could not verify it is you. Try again.')
  }, [onUnlock])

  const unlock = () => {
    setBusy(true)
    setMessage('')
    authenticate('Unlock Outspend').then(handle)
  }

  // Ask straight away when the lock screen appears.
  useEffect(() => {
    authenticate('Unlock Outspend').then(handle)
  }, [handle])

  return (
    <View style={styles.container}>
      <Ionicons name="lock-closed-outline" size={44} color={colors.primary} />
      <Text style={styles.title} accessibilityRole="header">Outspend is locked</Text>
      <Text style={styles.sub}>Use your fingerprint, face, or your phone&apos;s screen lock.</Text>
      {message ? <Text style={styles.message} accessibilityLiveRegion="polite">{message}</Text> : null}
      <Button title="Unlock" onPress={unlock} disabled={busy} style={styles.button} />
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  container: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: spacing.xxxl },
  title: { ...type.heading, color: colors.ink, marginTop: spacing.lg, textAlign: 'center' },
  sub: { ...type.bodyLarge, color: colors.mute, textAlign: 'center', marginTop: spacing.sm, marginBottom: spacing.xxl },
  message: { ...type.bodyBold, color: colors.alert, textAlign: 'center', marginBottom: spacing.lg },
  button: { minWidth: 200 },
}))
