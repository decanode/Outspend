// Investment money coming back (DESIGN.md N15): how much of it is profit. Saves on confirm.
import React, { useState } from 'react'
import { Text } from 'react-native'
import { Sheet, Field, Button } from './ui'
import { makeStyles } from '../theme/ThemeContext'
import { setInvestReturn } from '../data/kinds'
import { statedGain, countedAmount, roundMoney } from '../services/MoneyKind'
import { gainText, gainErrorText } from '../services/KindView'
import { formatMoney } from '../services/Analytics'
import { currencySymbolFor } from '../regions'
import { parseSignedAmount } from '../utils/format'
import { fieldAmount } from '../services/EntryInput'

/** tx: a stored payment for which MoneyKind.canHaveGain is true. commit(message, write) saves it. */
export default function ProfitSheet({ tx, onClose, commit }) {
  const styles = useStyles()
  const [text, setText] = useState(() => (statedGain(tx) ? fieldAmount(statedGain(tx)) : ''))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const total = countedAmount(tx)
  // NaN when it is not a number; rounded to 2 places like every typed amount.
  const typed = text.trim() ? roundMoney(Math.round(parseSignedAmount(text) * 100) / 100) : 0
  const valid = Number.isFinite(typed) && typed >= 0 && typed <= total

  const save = async () => {
    if (busy) return
    if (text.trim() && !(typed >= 0)) return setError(gainErrorText('amount'))
    setBusy(true)
    try {
      const result = await commit('Profit saved.', (model) => setInvestReturn(model, typed || 0))
      if (result && result.ok === false) { setError(gainErrorText(result.reason)); setBusy(false); return }
      onClose()
    } catch (e) {
      console.error('Saving the profit part failed', e)
      setError('Could not save. Please try again.')
      setBusy(false)
    }
  }

  return (
    <Sheet visible onClose={onClose} title="Investment money back">
      <Text style={styles.hint}>How much of the {formatMoney(total, tx.currency)} is profit? Profit counts as income. The rest is your own money coming back, so it does not.</Text>
      <Field label={`Profit (${currencySymbolFor()})`} value={text} keyboardType="decimal-pad" placeholder="0"
        onChangeText={(v) => { setText(v); setError('') }} onSubmitEditing={save} style={styles.field} />
      {valid ? <Text style={styles.hint} accessibilityLiveRegion="polite">{gainText(typed, roundMoney(total - typed))}</Text> : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="assertive">{error}</Text> : null}
      <Button title="Save" onPress={save} disabled={busy} />
      <Button title="Cancel" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  field: { marginBottom: spacing.md },
  error: { ...type.bodyBold, color: colors.alert, marginBottom: spacing.sm },
}))
