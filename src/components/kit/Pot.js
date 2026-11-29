import React, { useId, useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText } from 'react-native-svg'
import { useTheme } from '../../theme/ThemeContext'
import useEased from '../useEased'
import { POT_WIDTH, POT_HEIGHT, POT_BODY, liquidPath, valueFontSize } from './potGeometry'

const LEVEL_MS = 900

/**
 * The money pot, drawn for a hero (colored) background.
 * level: 0-1 how full; later changes glide. value: preformatted amount text. caption: short line
 * under it. The amount sits on its own dark label, so it reads the same at every level.
 */
export default function Pot({ level, value, caption, accessibilityLabel, width = POT_WIDTH, style }) {
  const { colors, fonts, fontSize } = useTheme()
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [first] = useState(() => Number(level) || 0)
  const liquid = liquidPath(useEased(Number(level) || 0, LEVEL_MS, first))
  const label = accessibilityLabel || ['Money pot', value, caption].filter(Boolean).join('. ')

  return (
    <View style={[{ alignItems: 'center' }, style]} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width={width} height={(width * POT_HEIGHT) / POT_WIDTH} viewBox={`0 0 ${POT_WIDTH} ${POT_HEIGHT}`}>
        <Defs>
          <ClipPath id={`body${id}`}><Path d={POT_BODY} /></ClipPath>
        </Defs>
        <Path d={POT_BODY} fill={colors.onHero} fillOpacity={0.12} />
        {liquid ? <G clipPath={`url(#body${id})`}><Path d={liquid} fill={colors.gold} /></G> : null}
        <Path d={POT_BODY} fill="none" stroke={colors.onHero} strokeWidth={4} />
        <Rect x="76" y="32" width="98" height="16" rx="8" fill={colors.onHero} />
        <Circle cx="125" cy="15" r="13" fill={colors.gold} />
        <Circle cx="125" cy="15" r="7" fill="none" stroke={colors.onGold} strokeWidth={2} />
        {/* onGold is the dark ink in both themes. */}
        <Rect x="40" y="86" width="170" height="76" rx="30" fill={colors.onGold} fillOpacity={0.88} />
        <SvgText x="125" y="130" textAnchor="middle" fill={colors.onHero} fontFamily={fonts.display} fontSize={valueFontSize(value)}>{value}</SvgText>
        {caption ? <SvgText x="125" y="150" textAnchor="middle" fill={colors.onHero} fontFamily={fonts.bold} fontSize={fontSize.caption}>{caption}</SvgText> : null}
      </Svg>
    </View>
  )
}
