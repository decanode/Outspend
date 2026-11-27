import React from 'react'
import { View, Text, ScrollView, Linking, Alert } from 'react-native'
import { makeStyles } from '../theme/ThemeContext'
import PageModal from '../components/PageModal'
import { Button } from '../components/ui'
import { SHORTCUT_URL } from '../config'

// Keep the wording short: the owner wants steps a user can follow at a glance.
const SHORTCUT_STEPS = [
  'Tap Get the shortcut.',
  'Tap Add Shortcut.',
]

const AUTOMATION_STEPS = [
  'Open Shortcuts. Tap Automation, then +.',
  'Choose Message.',
  'Message Contains: type debited.',
  'Choose Run Immediately. Tap Next.',
  'Tap New Blank Automation.',
  'Add the action Run Shortcut. Pick Add to Outspend.',
  'Set its Input to Shortcut Input. Tap Done.',
]

const Steps = ({ items }) => {
  const styles = useStyles()
  return items.map((text, i) => (
    <View key={text} style={styles.step}>
      <Text style={styles.stepNo}>{i + 1}</Text>
      <Text style={styles.stepText}>{text}</Text>
    </View>
  ))
}

const openShortcut = () =>
  Linking.openURL(SHORTCUT_URL).catch(() => Alert.alert('Could not open the link', 'Check your internet and try again.'))

/**
 * iPhone only. iOS never lets an app read your messages, so the "Add to Outspend" shortcut passes
 * them on, or you copy and paste one. Outspend asks before adding.
 */
export default function HowToCapture({ onClose }) {
  const styles = useStyles()
  return (
    <PageModal title="Add bank messages" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {SHORTCUT_URL ? (
          <>
            <Text style={styles.section} accessibilityRole="header">Get the shortcut</Text>
            <Button title="Get the shortcut" onPress={openShortcut} />
            <Steps items={SHORTCUT_STEPS} />

            <Text style={styles.section} accessibilityRole="header">Create the automation</Text>
            <Steps items={AUTOMATION_STEPS} />
            <Text style={styles.note}>For other bank words, repeat with spent or credited.</Text>
            <Text style={styles.note}>When Outspend opens, tap Add.</Text>
          </>
        ) : null}

        <Text style={styles.section} accessibilityRole="header">Or paste</Text>
        <Steps items={['Copy the bank message.', 'In Outspend, tap Paste on Today.']} />
      </ScrollView>
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  content: { paddingBottom: spacing.xxxl },
  section: { ...type.title, color: colors.ink, marginTop: spacing.lg, marginBottom: spacing.sm },
  step: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  stepNo: { ...type.bodyLargeBold, color: colors.primary, minWidth: 20 },
  stepText: { ...type.bodyLarge, color: colors.ink, flex: 1 },
  note: { ...type.body, color: colors.mute, marginTop: spacing.md },
}))
