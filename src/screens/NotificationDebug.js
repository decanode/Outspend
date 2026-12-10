import React, { useCallback, useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import PageModal from '../components/PageModal'
import { Button } from '../components/ui'
import { makeStyles } from '../theme/ThemeContext'
import { getDebugLog, clearDebugLog } from '../native/NotificationCapture'
import { parseQueueLine, notificationText, notificationToMessage } from '../services/NotificationParser'
import { analyzeSms } from '../services/RegexEngine'
import { formatDateTime } from '../utils/format'

/**
 * DEVELOPER ONLY (debug builds). The last notifications read from listed apps, as the phone gave them,
 * with what the parser makes of each, to collect real samples for the fixtures. Shown only on this
 * screen. Nothing here is uploaded, and the phone returns an empty list in a release build.
 */
export default function NotificationDebug({ onClose }) {
  const styles = useStyles()
  const [rows, setRows] = useState([])
  const show = (lines) => setRows(lines.map(parseQueueLine).filter(Boolean).reverse())
  const load = useCallback(async () => show(await getDebugLog()), [])
  useEffect(() => {
    let alive = true
    getDebugLog().then(lines => { if (alive) show(lines) })
    return () => { alive = false }
  }, [])

  const verdict = (n) => {
    const msg = notificationToMessage(n)
    if (!msg) return 'Ignored: not a completed payment, or not a listed app'
    const a = analyzeSms(msg.sender, msg.body, msg.timestamp, undefined, { notification: true, merchantHint: msg.merchantHint })
    return a.tx ? `Would add: ${a.tx.type} ${a.tx.amount} ${a.tx.merchant}` : `Not added: ${a.reject}`
  }

  return (
    <PageModal title="Notification samples" onClose={onClose}>
      <Text style={styles.note}>Developer only. Stays on this phone.</Text>
      <View style={styles.buttons}>
        <Button title="Refresh" variant="secondary" onPress={load} />
        <Button title="Clear" variant="ghost" onPress={async () => { await clearDebugLog(); load() }} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false}>
        {rows.length === 0 ? <Text style={styles.note}>Nothing captured yet.</Text> : null}
        {rows.map((n, i) => (
          <View key={`${n.postTime}-${i}`} style={styles.card}>
            <Text style={styles.meta}>{n.package} · {formatDateTime(n.postTime)}</Text>
            <Text style={styles.body} selectable>{notificationText(n)}</Text>
            <Text style={styles.verdict}>{verdict(n)}</Text>
          </View>
        ))}
      </ScrollView>
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  note: { ...type.caption, color: colors.mute, marginBottom: spacing.sm },
  buttons: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, gap: spacing.xs },
  meta: { ...type.caption, color: colors.mute },
  body: { ...type.body, color: colors.ink },
  verdict: { ...type.bodyBold, color: colors.ink },
}))
