import React from 'react'
import { ScrollView, Text, View } from 'react-native'
import PageModal from '../PageModal'
import { Button } from '../ui'
import NotificationDisclosure from './NotificationDisclosure'
import { makeStyles } from '../../theme/ThemeContext'
import { openListenerSettings } from '../../native/NotificationCapture'
import { updateSettings } from '../../services/Settings'

/**
 * The explanation shown BEFORE the phone's settings page opens (Google Play requires a clear
 * disclosure). `enabled` = access is already on: the page then explains how to turn it off.
 */
export default function NotificationAccessSheet({ enabled, onClose }) {
  const styles = useStyles()

  const turnOn = async () => {
    await updateSettings({ notificationAccessAccepted: true, notificationNudgeDismissedAt: null })
    await openListenerSettings()
    onClose()
  }

  return (
    <PageModal title="Payment notifications" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <NotificationDisclosure />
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
  text: { ...type.body, color: colors.mute, marginTop: spacing.md },
  buttons: { gap: spacing.sm, marginTop: spacing.xl },
}))
