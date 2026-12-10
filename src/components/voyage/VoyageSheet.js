import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, BackHandler, PanResponder, ScrollView, TouchableOpacity, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { makeStyles } from '../../theme/ThemeContext'
import useReduceMotion from '../useReduceMotion'

const HANDLE_ZONE = 28 // grab bar and its padding
const MIN_COLLAPSED = 160
const SNAP_DISTANCE = 60
const SNAP_VELOCITY = 0.4

// Drag handling. `live` always holds the latest open state, travel and callbacks.
const makeController = () => {
  const y = new Animated.Value(0)
  const base = { current: 0 } // the translateY at the start of a drag
  const live = { current: { open: false, travel: 0, setOpen: () => {}, settle: () => {} } }
  return { y, live, update: (v) => { live.current = v }, pan: makePan(y, base, live) }
}

const makePan = (y, base, live) => PanResponder.create({
  onStartShouldSetPanResponder: () => false,
  onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
  onPanResponderGrant: () => {
    y.stopAnimation((v) => { base.current = v })
  },
  onPanResponderMove: (_, g) => {
    const { travel: t } = live.current
    y.setValue(Math.max(0, Math.min(t, base.current + g.dy)))
  },
  onPanResponderRelease: (_, g) => {
    const { open: wasOpen, travel: t, setOpen: set, settle: back } = live.current
    const fast = Math.abs(g.vy) > SNAP_VELOCITY
    let next = wasOpen
    if (fast) next = g.vy < 0
    else if (Math.abs(g.dy) > SNAP_DISTANCE) next = g.dy < 0
    if (next !== wasOpen) set(next)
    else back(wasOpen, t)
  },
  onPanResponderTerminate: () => live.current.settle(live.current.open, live.current.travel),
})

/**
 * A pull-up sheet over its parent. `peek` is always visible; `children` scroll below it once expanded.
 * Uncontrolled by default; pass `expanded` (and `onExpandedChange`) to control it.
 */
export default function VoyageSheet({ peek, expanded, onExpandedChange, onPeekLayout, children }) {
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()
  const controlled = typeof expanded === 'boolean'
  const [inner, setInner] = useState(false)
  const open = controlled ? expanded : inner
  const [parentH, setParentH] = useState(0)
  const [peekH, setPeekH] = useState(0)

  const fullH = Math.round(parentH * 0.88)
  const collapsedVisible = Math.min(fullH || MIN_COLLAPSED, Math.max(MIN_COLLAPSED, HANDLE_ZONE + peekH))
  const travel = Math.max(0, fullH - collapsedVisible) // how far down the collapsed sheet sits

  const [{ y, live, update, pan }] = useState(makeController)

  const setOpen = useCallback((next) => {
    if (!controlled) setInner(next)
    if (onExpandedChange && next !== live.current.open) onExpandedChange(next)
  }, [controlled, onExpandedChange, live])

  const settle = useCallback((next, t) => {
    Animated.timing(y, { toValue: next ? 0 : t, duration: reduceMotion ? 0 : 260, useNativeDriver: true }).start()
  }, [y, reduceMotion])

  useEffect(() => { update({ open, travel, setOpen, settle }) })
  // The first time the size is known the sheet is put in place at once, so it never slides in from the open position.
  const placed = useRef(false)
  useEffect(() => {
    if (travel > 0 && !placed.current) { placed.current = true; y.setValue(open ? 0 : travel); return }
    settle(open, travel)
  }, [open, travel, settle, y])

  useEffect(() => {
    if (!open) return undefined
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setOpen(false); return true })
    return () => sub.remove()
  }, [open, setOpen])


  return (
    <View style={styles.layer} pointerEvents="box-none" onLayout={(e) => setParentH(e.nativeEvent.layout.height)}>
      {fullH > 0 ? (
        <Animated.View style={[styles.sheet, { height: fullH, transform: [{ translateY: y }] }]}>
          <View {...pan.panHandlers}>
            <TouchableOpacity style={styles.handleZone} onPress={() => setOpen(!open)} accessibilityRole="button"
              accessibilityLabel={open ? 'Show less' : 'Show more'} accessibilityState={{ expanded: open }}>
              <View style={styles.bar} />
            </TouchableOpacity>
            <View onLayout={(e) => { setPeekH(e.nativeEvent.layout.height); if (onPeekLayout) onPeekLayout(e) }}>{peek}</View>
          </View>
          <ScrollView scrollEnabled={open} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
            {children}
          </ScrollView>
        </Animated.View>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  // overflow hidden: the part of the sheet that is down is cut off at the screen's bottom edge, never over the tab bar.
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', overflow: 'hidden' },
  sheet: {
    backgroundColor: colors.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 12,
  },
  handleZone: { height: HANDLE_ZONE, alignItems: 'center', justifyContent: 'center', minHeight: 28 },
  bar: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line },
}))
