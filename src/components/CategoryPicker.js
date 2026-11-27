import React, { useEffect, useState } from 'react'
import { View, Text, Switch } from 'react-native'
import { Sheet, Chip, Button } from './ui'
import { CATEGORY_ID, categoryId, categoryInfo, pickerCategories, isIncomeValue } from '../constants/categories'
import { takesIncomeCategory } from '../services/MoneyKind'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { categoryChartColor } from '../services/ActivityView'
import { foodChoices } from '../services/KindView'
import { quickCategories } from '../services/EntryInput'
import { fetchLiveTransactions } from '../data/transactions'
import { toPlain } from '../data/util'
import { UNKNOWN_VENDOR } from '../services/RuleEngine'

/** The food sub-type chips shown under inline category buttons while food is chosen. */
export const FoodSubChips = ({ category, sub, onChange }) => {
  const styles = useStyles()
  if (!category || categoryId(category) !== CATEGORY_ID.FOOD) return null
  return (
    <View style={styles.list} accessibilityLabel="Kind of food">
      {foodChoices(category).map(c => (
        <Chip key={c.sub || 'any'} label={c.label} selected={(sub || null) === c.sub} onPress={() => onChange(c.sub)} />
      ))}
    </View>
  )
}

/**
 * onSelect(categoryValue, applyToAllFromMerchant, foodSubId)
 * With `tx` the four likeliest choices show first, then "More". Without it, every category shows.
 * `income` picks the side (N15); left out, it follows what `tx` counts as, else spending.
 */
export default function CategoryPicker(props) {
  // Mounted only while open, so every opening starts from fresh state.
  return props.visible ? <PickerBody {...props} /> : null
}

function PickerBody({ onClose, onSelect, current, currentSub = null, merchant, tx = null, offerApplyAll = true, income }) {
  const forIncome = income !== undefined ? income : !!tx && takesIncomeCategory(toPlain(tx))
  const styles = useStyles()
  const { colors } = useTheme()
  const [applyAll, setApplyAll] = useState(false)
  const [food, setFood] = useState(null) // the food value, while its sub-type is being chosen
  const [likely, setLikely] = useState(null)
  const [all, setAll] = useState(!tx)

  useEffect(() => {
    if (!tx) return undefined
    let alive = true
    const plain = toPlain(tx)
    fetchLiveTransactions()
      .then(history => { if (alive) setLikely(quickCategories(plain, history, Date.now(), current || null)) })
      .catch(e => { console.error('Could not rank categories', e); if (alive) setAll(true) })
    return () => { alive = false }
    // Ranked once per opening, so the choices do not move under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const choose = (value, sub = null) => onSelect(value, offerApplyAll && applyAll, sub)
  const press = (value) => (categoryId(value) === CATEGORY_ID.FOOD ? setFood(value) : choose(value))

  const values = all ? pickerCategories(forIncome).map(c => c.value) : likely || []
  // A hidden category that this payment already has stays visible, so the choice is clear.
  // One from the other side (stored before N15) is not offered.
  const shown = all && current && !values.includes(current) && isIncomeValue(current) === forIncome ? [...values, current] : values
  const applyLabel = `Apply to all from ${merchant}`

  return (
    <Sheet visible onClose={onClose} title={food ? 'What kind of food?' : forIncome ? 'Choose an income category' : 'Choose a category'}>
      {food ? (
        <>
          <View style={styles.list}>
            {foodChoices(food).map(c => (
              <Chip key={c.sub || 'any'} label={c.label} selected={current === food && (currentSub || null) === c.sub}
                onPress={() => choose(food, c.sub)} />
            ))}
          </View>
          <Button title="Back to categories" variant="ghost" onPress={() => setFood(null)} />
        </>
      ) : (
        <View style={styles.list}>
          {shown.map(value => (
            <Chip key={value} label={categoryInfo(value).label} color={categoryChartColor(value, colors.chart)}
              selected={current === value} onPress={() => press(value)} />
          ))}
          {!all ? <Chip label="More" onPress={() => setAll(true)} /> : null}
        </View>
      )}
      {offerApplyAll && merchant && merchant !== UNKNOWN_VENDOR ? (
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
