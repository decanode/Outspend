import React, { useState } from 'react'
import { View, Text, Modal, Pressable, TouchableOpacity, ScrollView } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import useReduceMotion from '../components/useReduceMotion'

/**
 * The full-screen story. slides: storySlides() output. It moves only when tapped (no timer),
 * and Android Back or the close button leaves it. Mount it to open, unmount to close.
 */
export default function Story({ title, slides, onClose }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReduceMotion()
  const [index, setIndex] = useState(0)
  const at = Math.min(index, slides.length - 1) // data can change while the story is open
  const slide = slides[at]
  if (!slide) return null
  const last = at === slides.length - 1
  const next = () => (last ? onClose() : setIndex(at + 1))

  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent>
      <StatusBar style="dark" />
      <View style={[styles.screen, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.progress} accessible accessibilityLabel={`Card ${at + 1} of ${slides.length}`}>
          {slides.map((s, i) => <View key={s.type} style={[styles.segment, i > at && styles.segmentAhead]} />)}
        </View>
        <View style={styles.topRow}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close story">
            <Ionicons name="close-outline" size={32} color={colors.onGold} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.scroll}>
          {/* Tapping the card advances; the button below does the same for screen readers. */}
          <Pressable onPress={next} style={styles.card} accessible={false}>
            <Text style={styles.headline} accessibilityLiveRegion="polite">{slide.headline}</Text>
            <View style={styles.plate} accessible accessibilityLabel={`${slide.figure} ${slide.label}`}>
              <Text style={styles.figure} numberOfLines={1} adjustsFontSizeToFit>{slide.figure}</Text>
              <Text style={styles.figureLabel}>{slide.label}</Text>
            </View>
            {slide.detail ? <Text style={styles.detail}>{slide.detail}</Text> : null}
          </Pressable>
        </ScrollView>
        <TouchableOpacity onPress={next} style={styles.next} accessibilityRole="button">
          <Text style={styles.nextText}>{last ? 'Done' : 'Next'}</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  screen: { flex: 1, backgroundColor: colors.gold, paddingHorizontal: spacing.xxl, gap: spacing.lg },
  progress: { flexDirection: 'row', gap: spacing.xs },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.onGold },
  segmentAhead: { opacity: 0.25 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { ...type.bodyLargeBold, color: colors.onGold, flex: 1 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 1 },
  card: { flexGrow: 1, gap: spacing.xl },
  headline: { ...type.heading, color: colors.onGold },
  plate: {
    flexGrow: 1, alignSelf: 'stretch', minHeight: 200, borderRadius: radius.hero, backgroundColor: colors.onGold,
    alignItems: 'center', justifyContent: 'center', padding: spacing.xxl,
  },
  figure: { ...type.display, color: colors.gold, textAlign: 'center', alignSelf: 'stretch' },
  figureLabel: { ...type.bodyLarge, color: colors.gold, textAlign: 'center' },
  detail: { ...type.title, color: colors.onGold },
  next: { minHeight: 56, borderRadius: radius.xl, backgroundColor: colors.onGold, alignItems: 'center', justifyContent: 'center' },
  nextText: { ...type.bodyLargeBold, color: colors.gold },
}))
