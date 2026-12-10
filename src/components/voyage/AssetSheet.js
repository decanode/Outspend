import React, { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { Sheet, Field, Button, Chip } from '../ui'
import { makeStyles } from '../../theme/ThemeContext'
import { ASSET_TYPES, assetProblem, assetTypeLabel, currentValue, hasMonthly, hasRate } from '../../services/Assets'
import { formatMoney } from '../../regions'
import { createAsset, updateAsset, deleteAsset } from '../../data/assets'
import { parseAmount } from '../../utils/format'
import { fieldAmount } from '../../services/EntryInput'

/**
 * Add or change something the user owns (a deposit, gold, a home...). Savings and cash come from Banks and cards.
 * A SIP, RD or pension can add a set amount every month: the value shown is then what it has grown to, and saving
 * restarts the count from the value typed here.
 */
export default function AssetSheet({ visible, asset, onClose, onSaved }) {
  return visible ? <Body asset={asset} onClose={onClose} onSaved={onSaved} /> : null
}

function Body({ asset, onClose, onSaved }) {
  const styles = useStyles()
  const [type, setType] = useState(asset ? asset.type : 'fd_rd')
  const [label, setLabel] = useState(asset ? asset.label : '')
  const grown = asset ? currentValue(asset) : null
  const [value, setValue] = useState(asset ? fieldAmount(grown.value) : '')
  const [monthly, setMonthly] = useState(asset && asset.monthly_amount > 0 ? fieldAmount(asset.monthly_amount) : '')
  const [day, setDay] = useState(asset && asset.day_of_month ? String(asset.day_of_month) : '')
  const [rate, setRate] = useState(asset && asset.rate > 0 ? String(asset.rate) : '')
  const [error, setError] = useState('')
  const hint = (ASSET_TYPES.find(t => t.key === type) || {}).hint

  const save = async () => {
    const amount = parseAmount(value)
    const monthlyOn = hasMonthly(type) && monthly.trim() !== ''
    const monthlyAmount = monthlyOn ? parseAmount(monthly) : null
    const dayNumber = monthlyOn ? Number(day.trim()) : null
    const rateNumber = monthlyOn && hasRate(type) && rate.trim() !== '' ? parseAmount(rate) : null
    const fields = {
      type, label: label.trim() || assetTypeLabel(type), value: amount === null ? NaN : amount,
      monthly_amount: monthlyOn ? (monthlyAmount === null ? NaN : monthlyAmount) : null,
      day_of_month: monthlyOn ? dayNumber : null,
      rate: monthlyOn && hasRate(type) && rate.trim() !== '' ? (rateNumber === null ? NaN : rateNumber) : null,
    }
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
      {grown && grown.months > 0 ? (
        <Text style={styles.hint}>{`Includes ${formatMoney(grown.added)} added over ${grown.months} month${grown.months === 1 ? '' : 's'} since you last typed it. Type the figure from your statement to correct it.`}</Text>
      ) : null}
      {hasMonthly(type) ? (
        <>
          <Field label="Added every month (optional)" value={monthly} onChangeText={(v) => { setMonthly(v); setError('') }} keyboardType="decimal-pad" placeholder="For a SIP, RD or pension top-up" style={styles.gap} />
          {monthly.trim() !== '' ? (
            <>
              <Field label="Day of the month" value={day} onChangeText={(v) => { setDay(v.replace(/[^0-9]/g, '')); setError('') }} keyboardType="number-pad" placeholder="1 to 31" maxLength={2} style={styles.gap} />
              {hasRate(type) ? <Field label="Interest a year, in percent (optional)" value={rate} onChangeText={(v) => { setRate(v); setError('') }} keyboardType="decimal-pad" placeholder="For example 7" style={styles.gap} /> : null}
              <Text style={styles.hint}>{hasRate(type) ? 'Each month the amount is added and the interest is worked out on the balance.' : 'Only what you put in is added. Market gains are not known, so type the real value from your statement now and then.'}</Text>
            </>
          ) : null}
        </>
      ) : null}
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
