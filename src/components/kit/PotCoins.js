import React, { useEffect, useState } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import { makeStyles } from '../../theme/ThemeContext'
import { coinColors } from '../../theme/tokens'
import { currencySymbolFor } from '../../regions'
import PotSparkle from './PotSparkle'
import { POT_WIDTH, POT_HEIGHT, coinPath, coinTiming } from './potGeometry'

const SIZE = 26 // in viewBox units
const TRAIL_MS = 60
// Glints around the pot once the incoming coins have landed: [x, y, size] in viewBox units.
const GLINTS = [[6, 44, 18], [240, 60, 22], [20, 150, 14], [232, 156, 16], [62, 8, 12], [192, 14, 14]]

/**
 * Coins dropping into (kind 'in') or jumping out of (kind 'out') the pot, with the amount on a
 * small label. Drawn over a pot of the given width. Transforms and opacity only, on the native
 * driver. Decoration: hidden from screen readers and never takes a touch. Remount (key) to replay.
 */
export default function PotCoins({ kind, count, label, width }) {
  const styles = useStyles()
  const scale = width / POT_WIDTH
  const symbol = currencySymbolFor()
  const mark = symbol && symbol.length === 1 ? symbol : null
  const [coins] = useState(() => Array.from({ length: count }, (_, i) => ({
    progress: new Animated.Value(0), trail: new Animated.Value(0), path: coinPath(kind, i),
  })))
  const [shown] = useState(() => new Animated.Value(0))
  const [glints] = useState(() => (kind === 'in' ? GLINTS.map(() => new Animated.Value(0)) : []))

  useEffect(() => {
    const { duration, gap } = coinTiming(count)
    const fly = (value, delay) => Animated.timing(value, { toValue: 1, duration, delay, easing: Easing.linear, useNativeDriver: true })
    const landed = duration + gap * (count - 1)
    const run = Animated.parallel([
      Animated.timing(shown, { toValue: 1, duration: 300, useNativeDriver: true }),
      ...coins.map((c, i) => fly(c.progress, i * gap)),
      ...(kind === 'in' ? coins.map((c, i) => fly(c.trail, i * gap + TRAIL_MS)) : []),
      ...glints.map((g, i) => Animated.timing(g, { toValue: 1, duration: 420, delay: landed - 300 + i * 60, easing: Easing.linear, useNativeDriver: true })),
    ])
    run.start()
    return () => run.stop()
  }, [coins, shown, glints, count, kind])

  const size = SIZE * scale
  const coin = (progress, path, key, ghost) => {
    const along = (outputRange) => progress.interpolate({ inputRange: path.at, outputRange })
    return (
      <Animated.View key={key} renderToHardwareTextureAndroid style={[styles.coin, {
        width: size, height: size, borderRadius: size / 2,
        opacity: along(ghost ? path.opacity.map(o => o * 0.3) : path.opacity),
        transform: [
          { translateX: along(path.x.map(x => x * scale - size / 2)) },
          { translateY: along(path.y.map(y => y * scale - size / 2)) },
          { perspective: 600 },
          { rotateY: along(path.turn) },
        ],
      }]}>
        {ghost ? null : (
          <View style={styles.ring}>
            {mark ? <Text style={[styles.mark, { fontSize: size * 0.42 }]} allowFontScaling={false}>{mark}</Text> : null}
          </View>
        )}
      </Animated.View>
    )
  }

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {kind === 'in' ? coins.map((c, i) => coin(c.trail, c.path, `trail${i}`, true)) : null}
      {coins.map((c, i) => coin(c.progress, c.path, `coin${i}`, false))}
      {glints.map((g, i) => {
        const [x, y, span] = GLINTS[i]
        const pulse = g.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] })
        return (
          <Animated.View key={`glint${i}`} style={[styles.glint, { left: (x - span / 2) * scale, top: (y - span / 2) * scale, opacity: pulse, transform: [{ scale: pulse }] }]}>
            <PotSparkle size={span * scale} color={coinColors.shine} />
          </Animated.View>
        )
      })}
      <Animated.View style={[styles.labelRow, {
        top: (POT_HEIGHT - 30) * scale, opacity: shown,
        transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
      }]}>
        <Text style={[styles.label, kind === 'in' ? styles.in : styles.out]}>{label}</Text>
      </Animated.View>
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type, fonts }) => ({
  layer: { overflow: 'visible' },
  // A thicker lower edge gives the flying coin some depth.
  coin: {
    position: 'absolute', left: 0, top: 0, backgroundColor: coinColors.faces[0], borderWidth: 1.5, borderBottomWidth: 3.5,
    borderColor: coinColors.edges[0], alignItems: 'center', justifyContent: 'center',
  },
  ring: { width: '72%', height: '72%', borderRadius: radius.xl, borderWidth: 1.5, borderColor: coinColors.rings[0], alignItems: 'center', justifyContent: 'center' },
  mark: { fontFamily: fonts.bold, color: coinColors.mark, includeFontPadding: false },
  glint: { position: 'absolute' },
  labelRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  label: { ...type.bodyLargeBold, backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  in: { color: colors.good },
  out: { color: colors.alert },
}))
