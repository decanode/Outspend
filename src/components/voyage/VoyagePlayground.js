import React, { useMemo, useRef, useState } from 'react'
import { ScrollView, Switch, Text, View } from 'react-native'
import PageModal from '../PageModal'
import { Button, Chip } from '../ui'
import VoyageScene from './VoyageScene'
import { TIER_NAMES } from '../../services/Voyage'
import { makeStyles, useTheme } from '../../theme/ThemeContext'
import useReduceMotion from '../useReduceMotion'

const WEATHERS = [['calm', 'Calm'], ['breezy', 'Breezy'], ['choppy', 'Choppy'], ['storm', 'Storm'], ['whirl', 'Whirl']]
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

function Stepper({ label, value, text, onChange, min, max, step = 1 }) {
  const styles = useStyles()
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{text !== undefined ? text : value}</Text>
      </View>
      <Button title="-" variant="secondary" disabled={value <= min} onPress={() => onChange(clamp(value - step, min, max))} accessibilityLabel={`Less ${label}`} style={styles.step} />
      <Button title="+" variant="secondary" disabled={value >= max} onPress={() => onChange(clamp(value + step, min, max))} accessibilityLabel={`More ${label}`} style={styles.step} />
    </View>
  )
}

/** Developer-only: try every boat, leak, chest level and sea. */
export default function VoyagePlayground({ onClose }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const reduceMotion = useReduceMotion()
  const [tier, setTier] = useState(3)
  const [stages, setStages] = useState([0, 2, 4])
  const [leakCount, setLeakCount] = useState(2)
  const [chest, setChest] = useState(10)
  const [weather, setWeather] = useState('calm')
  const [night, setNight] = useState(false)
  const [cheers, setCheers] = useState(0)
  const scene = useRef(null)

  const config = useMemo(() => ({
    tier,
    weather,
    night,
    coins: chest / 10,
    reduceMotion,
    leaks: stages.slice(0, leakCount).map((stage, i) => ({ stage, size: [0.8, 0.5, 0.3][i], pressure: [1, 0.78, 0.6][i] })),
  }), [tier, weather, night, chest, reduceMotion, stages, leakCount])

  const setStage = (i, v) => setStages(s => s.map((x, j) => (j === i ? v : x)))

  return (
    <PageModal title="Voyage playground" onClose={onClose}>
      <VoyageScene ref={scene} config={config} style={styles.scene} onCheer={() => setCheers(c => c + 1)} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <Stepper label="Boat" value={tier} text={`${tier}: ${TIER_NAMES[tier]}`} min={0} max={10} onChange={setTier} />
        <Stepper label="Leaks" value={leakCount} min={0} max={3} onChange={setLeakCount} />
        {Array.from({ length: leakCount }, (_, i) => (
          <Stepper key={i} label={`Boards on leak ${i + 1}`} value={stages[i]} min={0} max={5} onChange={(v) => setStage(i, v)} />
        ))}
        <Stepper label="Chest" value={chest} text={`${chest * 10} percent`} min={0} max={10} onChange={setChest} />
        <View style={styles.chips}>
          {WEATHERS.map(([key, label]) => <Chip key={key} label={label} selected={weather === key} onPress={() => setWeather(key)} />)}
        </View>
        <View style={styles.row}>
          <Text style={[styles.label, styles.rowText]}>Night</Text>
          <Switch value={night} onValueChange={setNight} accessibilityLabel="Night"
            trackColor={{ true: colors.primary, false: colors.line }} thumbColor={colors.surface} />
        </View>
        <Text style={styles.value}>Boat taps: {cheers}</Text>
        <Button title="Cheer" onPress={() => scene.current && scene.current.cheer()} accessibilityLabel="Cheer" style={styles.cheer} />
      </ScrollView>
    </PageModal>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  scene: { height: 380, borderRadius: radius.lg, alignSelf: 'stretch' },
  scroll: { paddingVertical: spacing.md, paddingBottom: spacing.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm },
  rowText: { flex: 1 },
  label: { ...type.bodyBold, color: colors.ink },
  value: { ...type.body, color: colors.mute },
  step: { minWidth: 56 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.sm },
  cheer: { marginTop: spacing.sm },
}))
