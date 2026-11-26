import React from 'react'
import { View, Text, ScrollView, Linking } from 'react-native'
import { makeStyles } from '../theme/ThemeContext'
import { Button } from '../components/ui'
import PageModal from '../components/PageModal'
import { SHORTCUT_URL } from '../config'

const Step = ({ n, children }) => {
  const styles = useStyles()
  return (
    <View style={styles.step}>
      <Text style={styles.stepNo}>{n}</Text>
      <Text style={styles.stepText}>{children}</Text>
    </View>
  )
}

/**
 * iPhone only. iOS never lets an app read your messages, so you hand over a bank message yourself:
 * select it, tap Share, choose the Outspend Shortcut. Nothing is sent anywhere.
 */
export default function HowToCapture({ onClose }) {
  const styles = useStyles()
  return (
    <PageModal title="Add bank messages" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Text style={styles.lead}>
          Apple does not allow any app to read your text messages, so Outspend cannot see them on its own. Instead you share a bank message to Outspend, and it is added in one tap. The message never leaves your phone.
        </Text>

        <Text style={styles.section} accessibilityRole="header">Each time</Text>
        <Step n="1">Open the bank message in Messages.</Step>
        <Step n="2">Touch and hold the message, tap More, and select it. Then tap the Share button.</Step>
        <Step n="3">Choose Add to Outspend. Outspend opens and shows what it understood.</Step>
        <Step n="4">Tap Add. If the shop is unknown, name it in Sort, from Today.</Step>
        <Text style={styles.note}>
          The transaction is dated today. Open it in Activity to change the date. Sharing the same message twice adds it once.
        </Text>

        <Text style={styles.section} accessibilityRole="header">One-time setup</Text>
        {SHORTCUT_URL ? (
          <Button title="Install the Add to Outspend shortcut" onPress={() => Linking.openURL(SHORTCUT_URL)} />
        ) : (
          <>
            <Text style={styles.stepText}>The one-tap install link is not available yet. Until it is, build the shortcut yourself in about a minute:</Text>
            <Step n="1">Open the Shortcuts app and tap + to make a new shortcut. Name it Add to Outspend.</Step>
            <Step n="2">Open the shortcut&apos;s details (the i button) and turn on Show in Share Sheet. Under Share Sheet Types keep only Text.</Step>
            <Step n="3">Add the action URL Encode (Encode Text, with URL as the type) and give it Shortcut Input.</Step>
            <Step n="4">Add the action Open URLs. Set its URL to outspend://capture?text= followed by the Encoded Text from the previous step.</Step>
            <Step n="5">Tap Done. It now appears in the share sheet for any text.</Step>
          </>
        )}

        <Text style={styles.section} accessibilityRole="header">Good to know</Text>
        <Text style={styles.note}>
          Outspend asks you to confirm every message before adding it, so a link from another app can never add a transaction on its own. Nothing is read in the background on iPhone: cards, UPI-style payments and refunds all work the same once a message is shared.
        </Text>
      </ScrollView>
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  content: { paddingBottom: spacing.xxxl },
  lead: { ...type.bodyLarge, color: colors.ink, marginBottom: spacing.sm },
  section: { ...type.title, color: colors.ink, marginTop: spacing.lg, marginBottom: spacing.sm },
  step: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  stepNo: { ...type.bodyLargeBold, color: colors.primary, minWidth: 20 },
  stepText: { ...type.bodyLarge, color: colors.ink, flex: 1 },
  note: { ...type.body, color: colors.mute, marginTop: spacing.sm },
}))
