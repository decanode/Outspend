import React, { useState } from 'react'
import { Text } from 'react-native'
import { Sheet, Field, Button } from './ui'
import { makeStyles } from '../theme/ThemeContext'
import { MIN_PASSPHRASE } from '../services/BackupService'

/** Passphrase for creating (asks twice) or restoring (once) a backup. */
export const PassphraseSheet = ({ mode, onClose, onSubmit }) => {
  const styles = useStyles()
  const creating = mode === 'create'
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (creating) {
      if (pass.length < MIN_PASSPHRASE) return setError(`Use at least ${MIN_PASSPHRASE} characters.`)
      if (pass !== again) return setError('The two passphrases do not match.')
    } else if (!pass) {
      return setError('Enter the passphrase used for this backup.')
    }
    setBusy(true)
    setError('')
    try {
      await onSubmit(pass)
    } catch (e) {
      setError(e.message || 'Something went wrong.')
      setBusy(false)
    }
  }

  return (
    <Sheet visible onClose={busy ? () => {} : onClose} title={creating ? 'Encrypt your backup' : 'Restore backup'}>
      <Text style={styles.hint}>
        {creating
          ? 'Your data is encrypted on this phone with this passphrase before it is saved. Nobody, including us, can open the file without it, and it cannot be recovered if you forget it.'
          : 'Enter the passphrase you chose when you made the backup. Restoring replaces everything currently in the app.'}
      </Text>
      <Field label="Passphrase" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" style={styles.field} />
      {creating ? <Field label="Repeat passphrase" value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" style={styles.field} /> : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title={busy ? 'Working… this can take a few seconds' : creating ? 'Create backup' : 'Restore'} onPress={submit} disabled={busy} />
      <Button title="Cancel" variant="ghost" onPress={onClose} disabled={busy} style={styles.cancel} />
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  field: { marginBottom: spacing.md },
  error: { ...type.bodyBold, color: colors.alert, marginBottom: spacing.sm },
  cancel: { marginTop: spacing.xs },
}))
