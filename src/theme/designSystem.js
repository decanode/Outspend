// TRANSITION ONLY: static colors for screens not yet migrated to useTheme(). They always follow the
// dark palette, and such screens are wrapped in <LegacyTheme>. New code must use useTheme().
import { palettes } from './tokens'

const dark = palettes.dark

export const COLORS = {
  background: dark.bg,
  textPrimary: dark.ink,
  textSecondary: dark.mute,
  emerald: dark.good, // Positive
  coral: dark.alert, // Expenses/Negative
  blue: dark.chart[4],
  amber: dark.gold,
  cardBorder: dark.line,
  cardFill: dark.surface,
  inputFill: dark.soft,
  sheet: dark.surface,
}

export const GLASS_STYLES = {
  card: {
    backgroundColor: COLORS.cardFill,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    overflow: 'hidden',
  },
}
