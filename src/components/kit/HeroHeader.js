import React from 'react'
import { View, Text } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useIsFocused } from '@react-navigation/native'
import { StatusBar } from 'expo-status-bar'
import { makeStyles } from '../../theme/ThemeContext'

/**
 * The colored header with rounded bottom corners. `right` is usually an icon button (give it an
 * accessibilityLabel and use colors.onHero). It draws under the status bar and asks for light
 * status bar content while its screen is focused. `children` sit below the title row.
 */
export default function HeroHeader({ title, right, children, style }) {
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  const focused = useIsFocused()
  return (
    <View style={[styles.hero, { paddingTop: insets.top + 12 }, style]}>
      {focused ? <StatusBar style="light" /> : null}
      {title || right ? (
        <View style={styles.topRow}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  hero: {
    backgroundColor: colors.hero, borderBottomLeftRadius: radius.hero, borderBottomRightRadius: radius.hero,
    paddingHorizontal: spacing.xxl, paddingBottom: spacing.xxl, gap: spacing.sm,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, gap: spacing.md },
  title: { ...type.bodyLarge, color: colors.onHero, flex: 1 },
}))
