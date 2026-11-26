import React, { useEffect, useRef, useState } from 'react'
import { Animated, PanResponder, useWindowDimensions } from 'react-native'

const THRESHOLD = 96

const isSideways = (g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5

/**
 * A card that can be thrown left or right. Swipes are only a shortcut: whoever uses this must
 * offer the same actions as buttons. Give it a new `key` for each card.
 * onSwipeRight / onSwipeLeft return false (or a promise of false) to bring the card back.
 */
export default function SwipeCard({ onSwipeRight, onSwipeLeft, reduceMotion, children, style }) {
  const { width } = useWindowDimensions()
  const [x] = useState(() => new Animated.Value(0))
  const latest = useRef({})
  useEffect(() => { latest.current = { onSwipeRight, onSwipeLeft, reduceMotion, width } })
  const [responder, setResponder] = useState(null)

  useEffect(() => {
    const back = () => {
      if (latest.current.reduceMotion) x.setValue(0)
      else Animated.spring(x, { toValue: 0, useNativeDriver: true }).start()
    }
    const finish = async (handler) => {
      if ((await handler()) === false) back()
    }
    const release = (_e, g) => {
      const direction = g.dx > THRESHOLD ? 1 : g.dx < -THRESHOLD ? -1 : 0
      const handler = direction === 1 ? latest.current.onSwipeRight : direction === -1 ? latest.current.onSwipeLeft : null
      if (!handler) return back()
      if (latest.current.reduceMotion) return finish(handler)
      Animated.timing(x, { toValue: direction * latest.current.width, duration: 160, useNativeDriver: true })
        .start(() => finish(handler))
    }
    setResponder(PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => isSideways(g),
      onMoveShouldSetPanResponderCapture: (_e, g) => isSideways(g),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => { if (!latest.current.reduceMotion) x.setValue(g.dx) },
      onPanResponderRelease: release,
      onPanResponderTerminate: back,
    }))
  }, [x])

  const rotate = x.interpolate({ inputRange: [-300, 300], outputRange: ['-8deg', '8deg'] })
  return (
    <Animated.View {...(responder ? responder.panHandlers : {})} style={[style, { transform: [{ translateX: x }, { rotate }] }]}>
      {children}
    </Animated.View>
  )
}
