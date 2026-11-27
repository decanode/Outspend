import React from 'react'
import { View, Text } from 'react-native'
import { makeStyles } from '../../theme/ThemeContext'
import { Sheet, Chip, Button } from '../ui'
import { ListRow } from '../kit'
import { TYPE_OPTIONS, PERIOD_OPTIONS, SHOW_OPTIONS, categoryOptions, tagOptions } from '../../services/ActivityView'

const Group = ({ title, options, value, onChange }) => {
  const styles = useStyles()
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle} accessibilityRole="header">{title}</Text>
      <View style={styles.chips}>
        {options.map(o => (
          <Chip key={String(o.value)} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  )
}

/** The one filter sheet: all six dimensions, applied as they are tapped. */
export default function FilterSheet({
  visible, onClose, filters, periodKey, accounts, tags, resultCount, hiddenCount,
  onType, onPeriod, onCategory, onAccount, onTag, onShow, onClear, onShowHidden,
}) {
  const styles = useStyles()
  return (
    <Sheet visible={visible} onClose={onClose} title="Filter payments">
      <Group title="Type" options={TYPE_OPTIONS} value={filters.type} onChange={onType} />
      <Group title="Period" options={PERIOD_OPTIONS} value={periodKey} onChange={onPeriod} />
      <Group title="Category" options={categoryOptions(filters.type)} value={filters.category} onChange={onCategory} />
      <Group title="Account" options={accounts} value={filters.account || null} onChange={onAccount} />
      {tags.length > 0 ? <Group title="Tag" options={tagOptions(tags)} value={filters.tag} onChange={onTag} /> : null}
      <Group title="Show" options={SHOW_OPTIONS} value={filters.show} onChange={onShow} />
      {hiddenCount > 0 ? (
        <ListRow icon="copy-outline" title="Hidden repeat messages" subtitle="See them or count them again" trailing={String(hiddenCount)} onPress={onShowHidden} />
      ) : null}
      <View style={styles.footer}>
        <Button title={`Show ${resultCount} payment${resultCount === 1 ? '' : 's'}`} onPress={onClose} />
        <Button title="Clear all filters" variant="ghost" onPress={onClear} />
      </View>
    </Sheet>
  )
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  group: { marginBottom: spacing.sm },
  groupTitle: { ...type.bodyBold, color: colors.mute, marginBottom: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  footer: { marginTop: spacing.lg, gap: spacing.sm },
}))
