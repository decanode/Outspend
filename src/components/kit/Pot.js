import React, { useId } from 'react'
import { View } from 'react-native'
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText } from 'react-native-svg'
import { useTheme } from '../../theme/ThemeContext'
import useEased from '../useEased'
import { POT_WIDTH, POT_HEIGHT, POT_BODY, liquidPath, valueFontSize } from './potGeometry'

/**
 * The money pot, drawn for a hero (colored) background.
 * level: 0-1 how full. value: preformatted amount text. caption: short line under it.
 */
export default function Pot({ level, value, caption, accessibilityLabel, width = POT_WIDTH, style }) {
  const { colors, fonts, fontSize } = useTheme()
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const liquid = liquidPath(useEased(Number(level) || 0))
  const label = accessibilityLabel || ['Money pot', value, caption].filter(Boolean).join('. ')

  const texts = (fill) => (
    <>
      <SvgText x="125" y="127" textAnchor="middle" fill={fill} fontFamily={fonts.display} fontSize={valueFontSize(value)}>{value}</SvgText>
      {caption ? <SvgText x="125" y="152" textAnchor="middle" fill={fill} fontFamily={fonts.bold} fontSize={fontSize.body}>{caption}</SvgText> : null}
    </>
  )

  return (
    <View style={[{ alignItems: 'center' }, style]} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width={width} height={(width * POT_HEIGHT) / POT_WIDTH} viewBox={`0 0 ${POT_WIDTH} ${POT_HEIGHT}`}>
        <Defs>
          <ClipPath id={`body${id}`}><Path d={POT_BODY} /></ClipPath>
          {liquid ? <ClipPath id={`liquid${id}`}><Path d={liquid} /></ClipPath> : null}
        </Defs>
        <Path d={POT_BODY} fill={colors.onHero} fillOpacity={0.12} />
        {liquid ? <G clipPath={`url(#body${id})`}><Path d={liquid} fill={colors.gold} /></G> : null}
        <Path d={POT_BODY} fill="none" stroke={colors.onHero} strokeWidth={4} />
        <Rect x="76" y="32" width="98" height="16" rx="8" fill={colors.onHero} />
        <Circle cx="125" cy="15" r="13" fill={colors.gold} />
        <Circle cx="125" cy="15" r="7" fill="none" stroke={colors.onGold} strokeWidth={2} />
        {texts(colors.onHero)}
        {/* Where the gold covers the text, it is redrawn in the on-gold color so it stays readable. */}
        {liquid ? <G clipPath={`url(#liquid${id})`}>{texts(colors.onGold)}</G> : null}
      </Svg>
    </View>
  )
}
