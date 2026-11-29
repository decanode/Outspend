import React, { useEffect, useState } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import { makeStyles } from '../../theme/ThemeContext'
import { POT_WIDTH, POT_HEIGHT, coinPath, coinTiming } from './potGeometry'

const SIZE = 26 // in viewBox units

/**
 * Coins dropping into (kind 'in') or jumping out of (kind 'out') the pot, with the amount on a
 * small label. Drawn over a pot of the given width. Transforms and opacity only, on the native
 * driver. Decoration: hidden from screen readers and never takes a touch. Remount (key) to replay.
 */
export default function PotCoins({ kind, count, label, width }) {
  const styles = useStyles()
  const scale = width / POT_WIDTH
  const [coins] = useState(() => Array.from({ length: count }, (_, i) => ({ progress: new Animated.Value(0), path: coinPath(kind, i) })))
  const [shown] = useState(() => new Animated.Value(0))

  useEffect(() => {
    const { duration, gap } = coinTiming(count)
    const run = Animated.parallel([
      Animated.timing(shown, { toValue: 1, duration: 300, useNativeDriver: true }),
      ...coins.map((c, i) => Animated.timing(c.progress, { toValue: 1, duration, delay: i * gap, easing: Easing.linear, useNativeDriver: true })),
    ])
    run.start()
    return () => run.stop()
  }, [coins, shown, count])

  const size = SIZE * scale
  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {coins.map(({ progress, path }, i) => {
        const along = (outputRange) => progress.interpolate({ inputRange: path.at, outputRange })
        return (
          <Animated.View key={i} renderToHardwareTextureAndroid style={[styles.coin, {
            width: size, height: size, borderRadius: size / 2, opacity: along(path.opacity),
            transform: [
              { translateX: along(path.x.map(x => x * scale - size / 2)) },
              { translateY: along(path.y.map(y => y * scale - size / 2)) },
              { perspective: 600 },
              { rotateY: along(path.turn) },
            ],
          }]}>
            <View style={styles.ring} />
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

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  layer: { overflow: 'visible' },
  coin: { position: 'absolute', left: 0, top: 0, backgroundColor: colors.gold, borderWidth: 2, borderColor: `${colors.onGold}99`, alignItems: 'center', justifyContent: 'center' },
  ring: { width: '62%', height: '62%', borderRadius: radius.xl, borderWidth: 1.5, borderColor: `${colors.onGold}99` },
  labelRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  label: { ...type.bodyLargeBold, backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  in: { color: colors.good },
  out: { color: colors.alert },
}))
