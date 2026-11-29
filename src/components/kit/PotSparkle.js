import React from 'react'
import Svg, { Path } from 'react-native-svg'

/** A small four-pointed glint. */
export default function PotSparkle({ size, color }) {
  return (
    <Svg width={size} height={size} viewBox="-10 -10 20 20">
      <Path d="M0-10L2-2 10 0 2 2 0 10-2 2-10 0-2-2z" fill={color} />
    </Svg>
  )
}
