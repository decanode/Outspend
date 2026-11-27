// "What was this?": choose what a payment counts as, with an optional "remember for this payee".
import React, { useEffect, useState } from 'react'
import { View, Text, Switch } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Sheet, Button } from './ui'
import { ListRow } from './kit'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { canRememberKind, earlierText } from '../services/KindView'

export const SwitchLine = ({ label, value, onValueChange }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  return (
    <View style={styles.switchRow}>
      <Text style={styles.switchText}>{label}</Text>
      <Switch value={value} onValueChange={onValueChange} trackColor={{ true: colors.primary, false: colors.line }}
        thumbColor={colors.surface} accessibilityLabel={label} />
    </View>
  )
}

/**
 * choices: KindView.kindChoices(). onSave(kind, { remember, applyToPast }); kind null = automatic.
 * payee: shown only when the payee can be remembered. loadPreview(kind) enables "earlier payments".
 * Mount it only while open, so each opening starts fresh.
 */
export default function KindSheet({ choices, current, payee, canReset, loadPreview, onSave, onClose, initialRemember = false, copiesCategory = false, onNotMine, note }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [kind, setKindChoice] = useState(current)
  const [remember, setRemember] = useState(initialRemember)
  const [past, setPast] = useState(false)
  const [preview, setPreview] = useState({ kind: null, found: null })
  const rememberable = !!payee && canRememberKind(kind)

  useEffect(() => {
    let alive = true
    if (loadPreview && remember && rememberable) {
      loadPreview(kind).then(found => { if (alive) setPreview({ kind, found }) })
        .catch(e => console.error('Could not check earlier payments', e))
    }
    return () => { alive = false }
    // loadPreview is a new function on every render of the caller; the choice is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, remember, rememberable])

  const earlier = preview.kind === kind ? earlierText(preview.found, copiesCategory) : null
  const save = () => onSave(kind, { remember: remember && rememberable, applyToPast: !!(remember && rememberable && past && earlier) })

  return (
    <Sheet visible onClose={onClose} title="What was this?">
      <View accessibilityRole="radiogroup">
        {choices.map(c => (
          <ListRow key={c.kind} icon={kind === c.kind ? 'radio-button-on' : 'radio-button-off'}
            iconColor={kind === c.kind ? colors.primary : colors.mute} title={c.label} subtitle={c.hint}
            accessibilityLabel={`${c.label}. ${c.hint}${kind === c.kind ? '. Selected' : ''}`}
            onPress={() => { setKindChoice(c.kind); setPast(false) }} />
        ))}
      </View>
      {/* Not a kind: it opens passing-through linking (N10), which asks for amounts before saving. */}
      {onNotMine ? (
        <ListRow icon="repeat-outline" iconColor={colors.mute} title="Not my money" subtitle="Borrowed or passed to someone, to be returned"
          accessibilityLabel="Not my money. Borrowed or passed to someone, to be returned. Opens the next step" onPress={onNotMine}
          trailing={<Ionicons name="chevron-forward" size={20} color={colors.mute} />} />
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      {rememberable ? <SwitchLine label={`Remember for ${payee}`} value={remember} onValueChange={setRemember} /> : null}
      {rememberable && remember && earlier ? (
        <>
          <SwitchLine label="Also change earlier payments" value={past} onValueChange={setPast} />
          <Text style={styles.note} accessibilityLiveRegion="polite">{earlier}</Text>
        </>
      ) : null}
      <Button title="Save" onPress={save} disabled={!kind} style={styles.save} />
      {canReset ? <Button title="Let Outspend decide again" variant="ghost" onPress={() => onSave(null, { remember: false, applyToPast: false })} /> : null}
    </Sheet>
  )
}

/** The one-line entry point: "What was this?" with the present answer. */
export const KindRow = ({ value, onPress }) => {
  const { colors } = useTheme()
  return (
    <ListRow icon="help-circle-outline" title="What was this?" subtitle={value} onPress={onPress}
      accessibilityLabel={`What was this? ${value}. Change`}
      trailing={<Ionicons name="chevron-forward" size={20} color={colors.mute} />} />
  )
}

/** A guess from the bundled merchant list. Nothing changes until the user taps it. */
export const SuggestionCard = ({ text, used, onAccept }) => {
  const styles = useStyles()
  return (
    <View style={styles.suggestion}>
      <Text style={styles.suggestionText}>Suggestion: {text}</Text>
      <Button title={used ? 'Chosen' : 'Use this'} variant="secondary" disabled={used} onPress={onAccept} />
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.sm },
  switchText: { ...type.bodyLarge, color: colors.ink, flex: 1 },
  note: { ...type.caption, color: colors.mute },
  save: { marginTop: spacing.md },
  suggestion: { borderRadius: radius.lg, backgroundColor: colors.soft, padding: spacing.md, gap: spacing.sm, marginVertical: spacing.sm },
  suggestionText: { ...type.body, color: colors.ink },
}))
