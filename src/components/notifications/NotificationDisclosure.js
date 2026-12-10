import React from 'react'
import { Text, View } from 'react-native'
import { makeStyles } from '../../theme/ThemeContext'
import { notificationAppNames } from '../../services/NotificationParser'

/**
 * The plain-language disclosure for payment notifications. One copy, shown before the phone's settings page
 * opens: from Settings, from the Today prompt and from onboarding. Google Play requires it to be clear.
 */
export default function NotificationDisclosure({ center = false }) {
  const styles = useStyles()
  const align = center ? styles.center : null
  return (
    <View>
      <Text style={[styles.lead, align]}>Catch small payments that no longer get a text.</Text>
      <Text style={[styles.text, align]}>
        Some banks have stopped sending a text for small payments. Your payment apps still show a notification for each one. Outspend can read those, so the payment is still recorded.
      </Text>

      <Text style={[styles.heading, align]} accessibilityRole="header">What it reads</Text>
      <Text style={[styles.text, align]}>Only the payment notifications of these apps: {notificationAppNames().join(', ')}. A notification from any other app is ignored the moment it arrives. It is never read or kept.</Text>

      <Text style={[styles.heading, align]} accessibilityRole="header">Where it goes</Text>
      <Text style={[styles.text, align]}>
        Everything is worked out on this phone. Nothing is sent anywhere. Outspend keeps the payment (amount, who, when) and the notification text on this phone only, the same as it does for a bank text. Notifications that are not payments, such as offers, reminders, requests and codes, are dropped.
      </Text>

      <Text style={[styles.heading, align]} accessibilityRole="header">Your choice</Text>
      <Text style={[styles.text, align]}>
        You can turn this off at any time in your phone’s notification access settings, or from Settings in Outspend. Without it, Outspend still works with bank texts and with payments you add yourself.
      </Text>
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  lead: { ...type.title, color: colors.ink, marginBottom: spacing.sm },
  heading: { ...type.bodyBold, color: colors.ink, marginTop: spacing.lg },
  text: { ...type.body, color: colors.mute, marginTop: spacing.xs },
  center: { textAlign: 'center' },
}))
