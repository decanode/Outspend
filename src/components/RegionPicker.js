import React, { useState } from 'react'
import { View, Text } from 'react-native'
import { Sheet, Chip, Button } from './ui'
import { makeStyles } from '../theme/ThemeContext'
import { REGIONS, currencyList, currencySymbol } from '../regions'

/**
 * Choose the country (sets currency, number style, date format and how messages are read).
 * "Other country" lets the user pick any supported currency.
 */
export default function RegionPicker({ visible, title = 'Where are you?', initialRegion, initialCurrency, warning, onClose, onSave }) {
  const styles = useStyles()
  const [region, setRegion] = useState(initialRegion || 'OTHER')
  const [currency, setCurrency] = useState(initialCurrency || 'USD')
  const selected = REGIONS.find(r => r.id === region)

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Text style={styles.hint}>
        This sets your currency, number and date format, and how bank messages are read.
      </Text>
      <View style={styles.chips}>
        {REGIONS.map(r => (
          <Chip key={r.id} label={r.id === 'OTHER' ? r.name : `${r.name} (${currencySymbol(r.currency)})`} selected={region === r.id} onPress={() => setRegion(r.id)} />
        ))}
      </View>
      {selected && selected.customCurrency ? (
        <>
          <Text style={styles.hint}>Currency</Text>
          <View style={styles.chips}>
            {currencyList().map(c => <Chip key={c} label={`${c} ${currencySymbol(c)}`} selected={currency === c} onPress={() => setCurrency(c)} />)}
          </View>
        </>
      ) : null}
      {selected && selected.smsProfile === 'GLOBAL' ? (
        <Text style={styles.note}>
          Bank messages outside India are read with a general English profile. If some are missed or misread, please report them so the profile can be tuned.
        </Text>
      ) : null}
      {warning ? <Text style={styles.warning}>{warning}</Text> : null}
      <Button title="Continue" onPress={() => onSave(region, selected && selected.customCurrency ? currency : null)} style={styles.save} />
      {onClose ? <Button title="Cancel" variant="ghost" onPress={onClose} style={styles.cancel} /> : null}
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  hint: { ...type.body, color: colors.mute, marginBottom: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  note: { ...type.body, color: colors.ink, marginTop: spacing.sm },
  warning: { ...type.bodyBold, color: colors.alert, marginTop: spacing.sm },
  save: { marginTop: spacing.lg },
  cancel: { marginTop: spacing.xs },
}))
