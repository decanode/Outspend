import React from 'react'
import { View, Text, ScrollView } from 'react-native'
import { makeStyles } from '../theme/ThemeContext'
import PageModal from '../components/PageModal'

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
 * copy it in Messages and paste it into Outspend, or let a Shortcuts automation pass it on.
 */
export default function HowToCapture({ onClose }) {
  const styles = useStyles()
  return (
    <PageModal title="Add bank messages" onClose={onClose}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Text style={styles.lead}>
          Apple does not allow any app to read your text messages directly. With a one-time Shortcuts automation, your iPhone can hand each new bank message to Outspend for you.
        </Text>

        <Text style={styles.section} accessibilityRole="header">Automatic background capture (recommended)</Text>
        <Step n="1">Open the Shortcuts app on your iPhone and tap Automation at the bottom.</Step>
        <Step n="2">Tap + in the top-right corner, then choose Message.</Step>
        <Step n="3">In &quot;Message Contains&quot;, enter keywords like debited, credited, or spent.</Step>
        <Step n="4">Select Run Immediately and turn off Notify When Run. Tap Next.</Step>
        <Step n="5">Choose New Blank Automation, tap Add Action, and search for Outspend.</Step>
        <Step n="6">Select &quot;Add transaction to Outspend&quot; and set the message to Shortcut Input.</Step>
        <Text style={styles.note}>
          After this, matching messages are saved without asking you. They appear in Outspend the next time you open it. If a payment looks like one you already have, you are asked to check it in Sort.
        </Text>

        <Text style={styles.section} accessibilityRole="header">Alternative: copy and paste</Text>
        <Step n="1">Open the bank message in Messages, touch and hold it, and tap Copy.</Step>
        <Step n="2">Open Outspend and tap Paste bank message on Today.</Step>
        <Step n="3">Check what Outspend understood and tap Add. If the payee is unknown, name it in Sort, from Today.</Step>
        <Text style={styles.note}>
          Pasting the same message twice adds it once. A pasted message is dated when you paste it; open it in Activity to change the date. To stop iPhone asking each time you paste, go to Settings &gt; Apps &gt; Outspend &gt; Paste from Other Apps &gt; Allow.
        </Text>

        <Text style={styles.section} accessibilityRole="header">Good to know</Text>
        <Text style={styles.note}>
          A pasted message is shown to you before it is added. Cards, bank transfers and refunds work the same either way. Messages that mention money but are not a completed payment are listed under Settings &gt; Capture &gt; Review skipped messages.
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
