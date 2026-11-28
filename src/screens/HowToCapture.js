import React, { useState } from 'react'
import { View, Text, ScrollView, Linking, Alert } from 'react-native'
import { makeStyles } from '../theme/ThemeContext'
import PageModal from '../components/PageModal'
import GuideVideo from '../components/GuideVideo'
import { Button } from '../components/ui'
import { SHORTCUT_URL } from '../config'

// Keep the wording short: the video carries the instructions. These match what it shows.
const STEPS = [
  'In Shortcuts, tap +, Automation, then Message.',
  'Change Sender to Message. Type debited.',
  'Keep Confirm Before Run off.',
  'Search and add: Add transaction to Outspend.',
  'Tap Message, Select Variable, then Message.',
  'Tap the tick, then Back.',
  'Do it again with credited.',
]

const openShortcut = () =>
  Linking.openURL(SHORTCUT_URL).catch(() => Alert.alert('Could not open the link', 'Check your internet and try again.'))

/** iPhone only. iOS never lets an app read your messages, so Shortcuts passes them on. */
export default function HowToCapture({ onClose }) {
  const styles = useStyles()
  const [written, setWritten] = useState(false)
  return (
    <PageModal title="Add bank messages" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <GuideVideo />
        {SHORTCUT_URL ? <Button title="Get the shortcut" onPress={openShortcut} /> : null}
        <Button title={written ? 'Hide written steps' : 'Written steps'} variant="ghost" onPress={() => setWritten(!written)} />
        {written ? STEPS.map((text, i) => (
          <View key={text} style={styles.step}>
            <Text style={styles.stepNo}>{i + 1}</Text>
            <Text style={styles.stepText}>{text}</Text>
          </View>
        )) : null}
        <Text style={styles.note}>Or copy a bank message and tap Paste on Today.</Text>
      </ScrollView>
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  content: { paddingBottom: spacing.xxxl, gap: spacing.sm },
  step: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  stepNo: { ...type.bodyLargeBold, color: colors.primary, minWidth: 20 },
  stepText: { ...type.bodyLarge, color: colors.ink, flex: 1 },
  note: { ...type.body, color: colors.mute, textAlign: 'center', marginTop: spacing.md },
}))
