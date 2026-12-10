import React, { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { Sheet, Field, Button, Chip } from '../ui'
import { makeStyles } from '../../theme/ThemeContext'
import { ASSET_TYPES, assetProblem, assetTypeLabel } from '../../services/Assets'
import { createAsset, updateAsset, deleteAsset } from '../../data/assets'
import { parseAmount } from '../../utils/format'
import { fieldAmount } from '../../services/EntryInput'

/** Add or change something the user owns (a deposit, gold, a home...). Savings and cash come from Banks and cards. */
export default function AssetSheet({ visible, asset, onClose, onSaved }) {
  return visible ? <Body asset={asset} onClose={onClose} onSaved={onSaved} /> : null
}

function Body({ asset, onClose, onSaved }) {
  const styles = useStyles()
  const [type, setType] = useState(asset ? asset.type : 'fd_rd')
  const [label, setLabel] = useState(asset ? asset.label : '')
  const [value, setValue] = useState(asset ? fieldAmount(asset.value) : '')
  const [error, setError] = useState('')
  const hint = (ASSET_TYPES.find(t => t.key === type) || {}).hint

  const save = async () => {
    const amount = parseAmount(value)
    const fields = { type, label: label.trim() || assetTypeLabel(type), value: amount === null ? NaN : amount }
    const problem = assetProblem(fields)
    if (problem) return setError(problem)
    try {
      if (asset) await updateAsset(asset.id, fields)
      else await createAsset(fields)
      onSaved()
    } catch (e) {
      console.error('Could not save the asset', e)
      setError('Could not save. Please try again.')
    }
  }

  const remove = () => Alert.alert('Remove this?', 'It will no longer count towards your boat.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: async () => { try { await deleteAsset(asset.id); onSaved() } catch (e) { console.error('Could not remove the asset', e); setError('Could not remove it. Please try again.') } } },
  ])

  return (
    <Sheet visible onClose={onClose} title={asset ? 'Change what you own' : 'Add something you own'}>
      <View style={styles.chips}>
        {ASSET_TYPES.map(t => <Chip key={t.key} label={t.label} selected={type === t.key} onPress={() => { setType(t.key); setError('') }} />)}
      </View>
      <Field label="Name (optional)" value={label} onChangeText={setLabel} placeholder={assetTypeLabel(type)} maxLength={40} style={styles.gap} />
      <Field label="What it is worth now" value={value} onChangeText={(v) => { setValue(v); setError('') }} keyboardType="decimal-pad" placeholder="0" style={styles.gap} />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button title="Save" onPress={save} style={styles.gap} />
      {asset ? <Button title="Remove" variant="ghost" onPress={remove} /> : null}
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.sm },
  gap: { marginBottom: spacing.md },
  hint: { ...type.caption, color: colors.mute, marginBottom: spacing.md },
  error: { ...type.body, color: colors.alert, marginBottom: spacing.md },
}))
