import { makeStyles } from '../../theme/ThemeContext'

export default makeStyles(({ colors, spacing, radius, type }) => ({
  block: { marginBottom: spacing.md },
  section: { marginTop: spacing.xl, gap: spacing.sm },
  heading: { ...type.title, color: colors.ink },
  label: { ...type.caption, color: colors.mute, marginBottom: spacing.xs },
  text: { ...type.body, color: colors.ink },
  strong: { ...type.bodyBold, color: colors.ink },
  note: { ...type.caption, color: colors.mute, marginTop: spacing.xs, marginBottom: spacing.xs },
  warn: { ...type.body, color: colors.alert, marginBottom: spacing.sm },
  error: { ...type.body, color: colors.alert, marginBottom: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.xs },
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: spacing.lg, gap: spacing.sm, marginTop: spacing.sm },
  box: { borderRadius: radius.lg, backgroundColor: colors.soft, padding: spacing.lg, gap: spacing.sm, marginTop: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  grow: { flex: 1 },
  amount: { ...type.bodyLargeBold, color: colors.ink, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  content: { paddingBottom: spacing.xxl },
}))
