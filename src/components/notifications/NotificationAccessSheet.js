import React from 'react'
import { ScrollView, Text, View } from 'react-native'
import PageModal from '../PageModal'
import { Button } from '../ui'
import { makeStyles } from '../../theme/ThemeContext'
import { openListenerSettings } from '../../native/NotificationCapture'
import { updateSettings } from '../../services/Settings'
import { notificationAppNames } from '../../services/NotificationParser'

/**
 * The explanation shown BEFORE the phone's settings page opens (Google Play requires a clear
 * disclosure). `enabled` = access is already on: the page then explains how to turn it off.
 */
export default function NotificationAccessSheet({ enabled, onClose }) {
  const styles = useStyles()
  const apps = notificationAppNames()

  const turnOn = async () => {
    await updateSettings({ notificationAccessAccepted: true, notificationNudgeDismissedAt: null })
    await openListenerSettings()
    onClose()
  }

  return (
    <PageModal title="Payment notifications" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <Text style={styles.lead}>Catch small payments that no longer get a text.</Text>
        <Text style={styles.text}>
          Some banks have stopped sending a text for small payments. Your payment apps still show a notification for each one. Outspend can read those, so the payment is still recorded.
        </Text>

        <Text style={styles.heading} accessibilityRole="header">What it reads</Text>
        <Text style={styles.text}>Only the payment notifications of these apps: {apps.join(', ')}. A notification from any other app is ignored the moment it arrives. It is never read or kept.</Text>

        <Text style={styles.heading} accessibilityRole="header">Where it goes</Text>
        <Text style={styles.text}>
          Everything is worked out on this phone. Nothing is sent anywhere. Outspend keeps the payment (amount, who, when) and the notification text on this phone only, the same as it does for a bank text. Notifications that are not payments, such as offers, reminders, requests and codes, are dropped.
        </Text>

        <Text style={styles.heading} accessibilityRole="header">Your choice</Text>
        <Text style={styles.text}>
          You can turn this off at any time in your phone’s notification access settings, or from Settings in Outspend. Without it, Outspend still works with bank texts and with payments you add yourself.
        </Text>
        {enabled ? null : <Text style={styles.text}>On the next screen, find Outspend and switch it on.</Text>}

        <View style={styles.buttons}>
          <Button title={enabled ? 'Open phone settings' : 'Continue to settings'} onPress={turnOn} />
          <Button title={enabled ? 'Close' : 'Not now'} variant="ghost" onPress={onClose} />
        </View>
      </ScrollView>
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  lead: { ...type.title, color: colors.ink, marginBottom: spacing.sm },
  heading: { ...type.bodyBold, color: colors.ink, marginTop: spacing.lg },
  text: { ...type.body, color: colors.mute, marginTop: spacing.xs },
  buttons: { gap: spacing.sm, marginTop: spacing.xl },
}))
