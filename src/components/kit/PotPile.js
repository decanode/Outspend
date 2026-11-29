import React, { memo } from 'react'
import { Ellipse, G, Path, Text as SvgText } from 'react-native-svg'
import { coinColors } from '../../theme/tokens'

const THICK = 3.2
const point = (rx, ry, degrees) => {
  const a = (degrees * Math.PI) / 180
  return `${(rx * Math.cos(a)).toFixed(1)} ${(ry * Math.sin(a)).toFixed(1)}`
}

/**
 * One coin lying in the heap. Memoised: while the level moves, only coins that arrive, leave or
 * hop are drawn again.
 */
const PileCoin = memo(function PileCoin({ coin, lift, symbol, font }) {
  const { x, y, rx, ry, tilt, tone, mark } = coin
  const shineX = rx * 0.86
  const shineY = ry * 0.82
  return (
    <G transform={`translate(${x} ${y - lift}) rotate(${tilt})`}>
      <Path d={`M${-rx} 0v${THICK}a${rx} ${ry} 0 0 0 ${2 * rx} 0v${-THICK}z`} fill={coinColors.edges[tone]} stroke={coinColors.edgeLine} strokeWidth={0.8} />
      <Ellipse rx={rx} ry={ry} fill={coinColors.faces[tone]} stroke={coinColors.line} strokeWidth={0.8} />
      <Ellipse rx={rx * 0.68} ry={ry * 0.66} fill="none" stroke={coinColors.rings[tone]} strokeWidth={1.3} />
      {mark && symbol ? (
        <G transform="scale(1 0.62)">
          <SvgText y="4.5" textAnchor="middle" fill={coinColors.mark} fontFamily={font} fontSize={13}>{symbol}</SvgText>
        </G>
      ) : null}
      <Path d={`M${point(shineX, shineY, 198)}A${shineX} ${shineY} 0 0 1 ${point(shineX, shineY, 292)}`} fill="none" stroke={coinColors.shine} strokeWidth={1.2} strokeLinecap="round" />
    </G>
  )
})

export default PileCoin
