import React, { useEffect, useState } from 'react'
import { View, Text, Alert } from 'react-native'
import { makeStyles } from '../../theme/ThemeContext'
import { Sheet, Button, EmptyState } from '../ui'
import { listMergedDuplicates, unmergeDuplicate } from '../../data/duplicates'
import { formatMoney } from '../../services/Analytics'
import { afterChange } from '../../services/PostChange'
import { formatDateTime } from '../../utils/format'

/**
 * Second messages hidden as repeats of one payment, each of which can be counted again.
 * `version` changes whenever the set of hidden rows changes.
 */
export default function HiddenRepeatsSheet({ onClose, version }) {
  const styles = useStyles()
  const [pairs, setPairs] = useState(null)

  useEffect(() => {
    let alive = true
    listMergedDuplicates()
      .then(rows => { if (alive) setPairs(rows) })
      .catch(() => { if (alive) setPairs([]) })
    return () => { alive = false }
  }, [version])

  const restore = async (id) => {
    try {
      await unmergeDuplicate(id)
      afterChange().catch(() => {})
    } catch {
      Alert.alert('Could not restore the payment', 'Please try again.')
    }
  }

  return (
    <Sheet visible onClose={onClose} title="Hidden repeat messages">
      <Text style={styles.hint}>Each was treated as a second message about one payment, so it is not counted. Nothing was deleted.</Text>
      {pairs && !pairs.length ? <EmptyState title="Nothing hidden" /> : null}
      {(pairs || []).map(({ duplicate, original }) => (
        <View key={duplicate.id} style={styles.item}>
          <Text style={styles.title}>{duplicate.merchant}, {formatMoney(duplicate.amount, duplicate.currency)}</Text>
          <Text style={styles.sub}>{formatDateTime(duplicate.timestamp)}</Text>
          {duplicate.raw_text ? <Text style={styles.sub} numberOfLines={3}>{duplicate.raw_text}</Text> : null}
          <Text style={styles.sub}>
            {original && !original.is_deleted
              ? `Counted once as ${original.merchant}, ${formatDateTime(original.timestamp)}`
              : 'The payment it repeated is no longer in your list.'}
          </Text>
          <Button title="Not a repeat, count it" variant="secondary" onPress={() => restore(duplicate.id)} style={styles.button} />
        </View>
      ))}
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  item: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  title: { ...type.bodyBold, color: colors.ink },
  sub: { ...type.caption, color: colors.mute, marginTop: spacing.xs },
  button: { marginTop: spacing.sm },
}))
