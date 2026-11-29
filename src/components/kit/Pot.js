import React, { useEffect, useId, useState } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
import { useTheme } from '../../theme/ThemeContext'
import { coinColors } from '../../theme/tokens'
import { currencySymbolFor } from '../../regions'
import useEased from '../useEased'
import useReduceMotion from '../useReduceMotion'
import PileCoin from './PotPile'
import PotSparkle from './PotSparkle'
import { POT_WIDTH, POT_HEIGHT, POT_BODY, pileAt, coinLift, twinkleSpots, valueFontSize } from './potGeometry'

const LEVEL_MS = 900
const BODY_MS = 2000
const STILL = { at: [0, 1], value: [0, 0] }
// The pot gives a little as coins land in it, and rocks while they jump out. Times follow coinPath.
const GIVE = { at: [0, 0.38, 0.44, 0.5, 0.56, 0.62, 0.68, 0.74, 0.8, 0.86, 1], value: [0, 0, 0.03, 0, 0.03, 0, 0.025, 0, 0.02, 0, 0] }
const ROCK = { at: [0, 0.05, 0.12, 0.2, 0.28, 0.36, 0.44, 0.52, 0.62, 1], value: [0, 2.6, -2.6, 2.2, -2, 1.4, -1, 0.5, 0, 0] }

/** Squash (money in) or rock (money out) of the whole pot, on the native driver. */
const useBodyMotion = (motion) => {
  const [progress] = useState(() => new Animated.Value(0))
  const key = motion ? motion.key : null
  useEffect(() => {
    progress.setValue(0)
    if (key === null) return undefined
    const run = Animated.timing(progress, { toValue: 1, duration: BODY_MS, easing: Easing.linear, useNativeDriver: true })
    run.start()
    return () => run.stop()
  }, [key, progress])
  const kind = motion ? motion.kind : null
  const give = kind === 'in' ? GIVE : STILL
  const rock = kind === 'out' ? ROCK : STILL
  const along = ({ at, value }, map) => progress.interpolate({ inputRange: at, outputRange: value.map(map) })
  return [
    { rotate: along(rock, v => `${v}deg`) },
    { scaleX: along(give, v => 1 + v * 0.7) },
    { scaleY: along(give, v => 1 - v) },
  ]
}

/** A glint that comes and goes now and then on a coin of the resting heap. */
function Twinkle({ x, y, size, wait }) {
  const [shown] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const step = (toValue, duration, delay = 0) => Animated.timing(shown, { toValue, duration, delay, useNativeDriver: true })
    const loop = Animated.loop(Animated.sequence([step(1, 260, wait), step(0, 300), step(0, 1, 2800 - wait)]))
    loop.start()
    return () => loop.stop()
  }, [shown, wait])
  return (
    <Animated.View style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, opacity: shown, transform: [{ scale: shown }] }}>
      <PotSparkle size={size} color={coinColors.shine} />
    </Animated.View>
  )
}

/** Writing with an edge around it, so it reads over coins and glass alike without a box. */
function PotText({ y, size, font, fill, children }) {
  const text = { x: POT_WIDTH / 2, textAnchor: 'middle', fontFamily: font, fontSize: size }
  return (
    <G>
      <SvgText {...text} y={y + 2.2} fill={coinColors.potShade} fillOpacity={0.3}>{children}</SvgText>
      <SvgText {...text} y={y} fill={coinColors.potInk} stroke={coinColors.potInk} strokeWidth={size > 20 ? 5 : 4} strokeLinejoin="round">{children}</SvgText>
      <SvgText {...text} y={y} fill={fill}>{children}</SvgText>
    </G>
  )
}

/**
 * The money pot, drawn for a hero (colored) background: a glass pot holding a heap of coins.
 * level: 0-1 how full; later changes glide. value: preformatted amount text. caption: short line
 * under it. motion: { key, kind: 'in' | 'out' } while coins play. twinkle: let a resting heap glint.
 */
export default function Pot({ level, value, caption, accessibilityLabel, motion = null, twinkle = false, width = POT_WIDTH, style }) {
  const { colors, fonts, fontSize } = useTheme()
  const reduceMotion = useReduceMotion()
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const target = Number(level) || 0
  const [first] = useState(() => target)
  const shown = useEased(target, LEVEL_MS, first)
  const strength = Math.min(1, Math.abs(target - shown) * 12) // 0 once the heap has settled
  const bodyMotion = useBodyMotion(reduceMotion ? null : motion)
  const symbol = currencySymbolFor()
  const mark = symbol && symbol.length === 1 ? symbol : null // longer codes do not fit on a coin
  const label = accessibilityLabel || ['Money pot', value, caption].filter(Boolean).join('. ')
  const height = (width * POT_HEIGHT) / POT_WIDTH
  const scale = width / POT_WIDTH
  const glints = twinkle && !reduceMotion && !motion && strength === 0 ? twinkleSpots(target) : []

  return (
    <View style={[{ alignItems: 'center' }, style]} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Animated.View style={{ width, height, transformOrigin: 'bottom', transform: bodyMotion }}>
        <Svg width={width} height={height} viewBox={`0 0 ${POT_WIDTH} ${POT_HEIGHT}`}>
          <Defs>
            <ClipPath id={`body${id}`}><Path d={POT_BODY} /></ClipPath>
            <LinearGradient id={`glass${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.onHero} stopOpacity={0.18} />
              <Stop offset="1" stopColor={colors.onHero} stopOpacity={0.06} />
            </LinearGradient>
            <RadialGradient id={`glow${id}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={colors.gold} stopOpacity={0.34} />
              <Stop offset="1" stopColor={colors.gold} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id={`ground${id}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={coinColors.potShade} stopOpacity={0.55} />
              <Stop offset="1" stopColor={coinColors.potShade} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx="125" cy="130" rx="125" ry="82" fill={`url(#glow${id})`} />
          <Ellipse cx="125" cy="204" rx="104" ry="8" fill={`url(#ground${id})`} />
          <Path d={POT_BODY} fill={`url(#glass${id})`} />
          <G clipPath={`url(#body${id})`}>
            {pileAt(shown).map(coin => (
              <PileCoin key={coin.id} coin={coin} lift={coinLift(coin, shown, strength)} symbol={mark} font={fonts.bold} />
            ))}
          </G>
          {/* Shine on the glass, kept low so it never crosses the amount. */}
          <Path d="M38 158q10 22 36 32" fill="none" stroke={colors.onHero} strokeOpacity={0.6} strokeWidth={6} strokeLinecap="round" />
          <Circle cx="35" cy="147" r="3.5" fill={colors.onHero} fillOpacity={0.7} />
          <Path d={POT_BODY} fill="none" stroke={colors.onHero} strokeWidth={3.2} strokeLinejoin="round" />
          <Rect x="74" y="31" width="102" height="18" rx="9" fill={colors.onHero} />
          <Rect x="80" y="41" width="90" height="5" rx="2" fill={coinColors.lip} />
          <Ellipse cx="125" cy="36" rx="25" ry="3" fill={coinColors.mouth} />
          <PotText y={132} size={valueFontSize(value)} font={fonts.display} fill={colors.onHero}>{value}</PotText>
          {caption ? <PotText y={156} size={fontSize.caption + 1} font={fonts.bold} fill={colors.onHero}>{caption}</PotText> : null}
        </Svg>
        {glints.length ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {glints.map((g, i) => <Twinkle key={g.id} x={g.x * scale} y={g.y * scale} size={13 * scale} wait={300 + i * 900} />)}
          </View>
        ) : null}
      </Animated.View>
    </View>
  )
}
