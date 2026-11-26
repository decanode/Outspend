import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Appearance, StyleSheet, useColorScheme } from 'react-native'
import { getSettings, updateSettings } from '../services/Settings'
import { palettes, spacing, radius, fontSize, fonts, type, resolveScheme, THEME_PREFERENCES } from './tokens'

const buildTheme = (scheme, preference, setPreference) => ({
  scheme, isDark: scheme === 'dark', colors: palettes[scheme], spacing, radius, fontSize, fonts, type, preference, setPreference,
})

const ThemeContext = createContext(buildTheme('dark', 'system', () => {}))

// Keeps native UI (date picker, alerts, system bar icons) in step with the in-app choice.
const applyNative = (preference) => Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference)

/** Re-reads the saved preference whenever `reloadKey` changes (startup, restore, reset). */
export function ThemeProvider({ reloadKey, children }) {
  const systemScheme = useColorScheme()
  const [preference, setState] = useState('system')

  useEffect(() => {
    let alive = true
    getSettings().then(s => {
      if (!alive) return
      const saved = THEME_PREFERENCES.includes(s.themePreference) ? s.themePreference : 'system'
      applyNative(saved)
      setState(saved)
    })
    return () => { alive = false }
  }, [reloadKey])

  const setPreference = useCallback((next) => {
    if (!THEME_PREFERENCES.includes(next)) return Promise.resolve()
    applyNative(next)
    setState(next)
    return updateSettings({ themePreference: next })
  }, [])

  const scheme = resolveScheme(preference, systemScheme)
  const theme = useMemo(() => buildTheme(scheme, preference, setPreference), [scheme, preference, setPreference])
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
}

/**
 * TRANSITION ONLY. Screens that still use the static COLORS are dark; wrapping them here makes the
 * themed base components inside them dark too. Remove a screen's wrapper when it is migrated.
 */
export function LegacyTheme({ children }) {
  const { preference, setPreference } = useContext(ThemeContext)
  const theme = useMemo(() => buildTheme('dark', preference, setPreference), [preference, setPreference])
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
}

export const useTheme = () => useContext(ThemeContext)

/** const useStyles = makeStyles(theme => ({ box: { backgroundColor: theme.colors.bg } })) */
export const makeStyles = (factory) => {
  const cache = new WeakMap() // one sheet per palette
  return () => {
    const theme = useTheme()
    let sheet = cache.get(theme.colors)
    if (!sheet) {
      sheet = StyleSheet.create(factory(theme))
      cache.set(theme.colors, sheet)
    }
    return sheet
  }
}
