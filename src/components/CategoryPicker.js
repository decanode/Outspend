import React, { useState } from 'react'
import { View, Text, Switch } from 'react-native'
import { Sheet, Chip } from './ui'
import { CATEGORIES } from '../constants/categories'
import { makeStyles, useTheme } from '../theme/ThemeContext'

/** onSelect(categoryName, applyToAllFromMerchant) */
export default function CategoryPicker({ visible, onClose, onSelect, current, merchant, offerApplyAll = true }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const [applyAll, setApplyAll] = useState(false)
  const applyLabel = `Apply to all from ${merchant}`
  return (
    <Sheet visible={visible} onClose={onClose} title="Choose a category">
      <View style={styles.list}>
        {CATEGORIES.map(c => (
          <Chip
            key={c.name}
            label={c.name}
            color={c.color}
            selected={current === c.name}
            onPress={() => { onSelect(c.name, offerApplyAll && applyAll); setApplyAll(false) }}
          />
        ))}
      </View>
      {offerApplyAll && merchant && merchant !== 'Unknown Vendor' ? (
        <View style={styles.applyRow}>
          <Text style={styles.applyText}>{applyLabel}</Text>
          <Switch value={applyAll} onValueChange={setApplyAll} trackColor={{ true: colors.primary, false: colors.line }}
            thumbColor={colors.surface} accessibilityLabel={applyLabel} />
        </View>
      ) : null}
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  list: { flexDirection: 'row', flexWrap: 'wrap' },
  applyRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.md },
  applyText: { ...type.bodyLarge, color: colors.ink, flex: 1 },
}))
