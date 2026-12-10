import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, AppState } from 'react-native'
import { NavigationContainer, DarkTheme, DefaultTheme, useFocusEffect } from '@react-navigation/native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { Ionicons } from '@expo/vector-icons'
import { ThemeProvider, useTheme, makeStyles } from './src/theme/ThemeContext'
import useAppFonts from './src/theme/useAppFonts'
import TransactionForm from './src/components/TransactionForm'
import { saveNewEntry } from './src/data/entries'

import Today from './src/screens/Today'
import Ledger from './src/screens/Ledger'
import { uniqueToken } from './src/utils/format'
import Money from './src/screens/Money'
import Settings from './src/screens/Settings'
import LockScreen from './src/components/LockScreen'
import useCaptureLink from './src/components/useCaptureLink'
import { insightsLinkParams } from './src/services/ActivityView'
import usePendingCaptures from './src/components/usePendingCaptures'
import Paywall from './src/screens/Paywall'
import Onboarding from './src/screens/Onboarding'
import ErrorBoundary from './src/components/ErrorBoundary'
import { AppContext } from './src/AppContext'
import { loadSettings, updateSettings, resetSettings } from './src/services/Settings'
import { loadCategories } from './src/data/categories'
import { getAccessState, ensureTrialStarted } from './src/services/BillingService'
// Importing BackgroundSync defines the background task at module scope, as the OS requires.
import { registerBackgroundSync } from './src/services/BackgroundSync'
import * as Notifications from 'expo-notifications'
import { refreshReminders, ensureNotificationSetup, handleNotificationResponse } from './src/services/NotificationService'
import { syncInbox } from './src/services/SmsIngest'
import { refreshNotificationCapture } from './src/services/NotificationIngest'
import { hasSmsPermission } from './src/services/Permissions'
import { isLockActive } from './src/services/AppLock'
import { shouldLockOnResume } from './src/services/LockLogic'
import { applyRegionSettings, guessRegionId } from './src/regions'
import { afterChange } from './src/services/PostChange'

const Tab = createBottomTabNavigator()

// The three tabs in the bar. Analytics and Settings are also routes, opened from Today.
// "Ledger" keeps its old route name so existing navigate('Ledger', ...) links keep working.
const BAR_TABS = {
  Today: { label: 'Today', icon: 'home-outline' },
  Ledger: { label: 'Activity', icon: 'list-outline' },
  Money: { label: 'Money', icon: 'wallet-outline' },
}

const AppTabBar = ({ state, navigation, onAdd }) => {
  const styles = useStyles()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {state.routes.map((route, index) => {
        const tab = BAR_TABS[route.name]
        if (!tab) return null
        const focused = state.index === index
        const press = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params)
        }
        return (
          <TouchableOpacity key={route.key} style={styles.tab} onPress={press} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={tab.label}>
            <View style={[styles.pill, focused && styles.pillActive]}>
              <Ionicons name={tab.icon} size={20} color={focused ? colors.primary : colors.mute} />
            </View>
            <Text style={[styles.tabLabel, focused && styles.tabLabelActive]} numberOfLines={1}>{tab.label}</Text>
          </TouchableOpacity>
        )
      })}
      <TouchableOpacity style={styles.add} onPress={onAdd} accessibilityRole="button" accessibilityLabel="Add payment">
        <Ionicons name="add" size={32} color={colors.onPrimary} />
      </TouchableOpacity>
    </View>
  )
}

// Analytics now lives in the Activity tab: this route only forwards links to Insights.
const AnalyticsLink = ({ navigation, route }) => {
  useFocusEffect(useCallback(() => {
    navigation.navigate('Ledger', insightsLinkParams(route.params, uniqueToken()))
  }, [navigation, route.params]))
  return null
}

const MainTabs = ({ navigationKey }) => {
  const { colors, isDark } = useTheme()
  const [adding, setAdding] = useState(false)

  const navTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme
    return { ...base, colors: { ...base.colors, primary: colors.primary, background: colors.bg, card: colors.surface, text: colors.ink, border: colors.line } }
  }, [colors, isDark])

  const saveManual = async (values, meta) => {
    await saveNewEntry(values, { source: 'MANUAL', ...meta })
    setAdding(false)
    afterChange().catch(() => {})
  }

  const renderTabBar = useCallback((props) => <AppTabBar {...props} onAdd={() => setAdding(true)} />, [])

  return (
    <>
      <NavigationContainer theme={navTheme} key={navigationKey}>
        <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={renderTabBar}>
          <Tab.Screen name="Today" component={Today} />
          <Tab.Screen name="Ledger" component={Ledger} />
          <Tab.Screen name="Money" component={Money} />
          <Tab.Screen name="Analytics" component={AnalyticsLink} />
          <Tab.Screen name="Settings" component={Settings} />
        </Tab.Navigator>
      </NavigationContainer>
      <TransactionForm visible={adding} onClose={() => setAdding(false)} onSave={saveManual} voice cashChoices />
    </>
  )
}

const Splash = () => {
  const { colors } = useTheme()
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  )
}

const Root = ({ children }) => {
  const { colors } = useTheme()
  return <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>{children}</GestureHandlerRootView>
}

// Icons that suit the theme's background. HeroHeader asks for light ones while its screen is focused.
const AppStatusBar = () => {
  const { isDark } = useTheme()
  return <StatusBar style={isDark ? 'light' : 'dark'} />
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line },
  tab: { flex: 1, minHeight: 80, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  pill: { width: 56, height: 32, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  pillActive: { backgroundColor: colors.soft },
  tabLabel: { ...type.caption, color: colors.ink },
  tabLabelActive: { fontFamily: type.bodyBold.fontFamily },
  add: { width: 60, height: 60, marginLeft: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
}))

export default function App() {
  const [isReady, setIsReady] = useState(false)
  const [isOnboarded, setIsOnboarded] = useState(false)
  const [locked, setLocked] = useState(false)
  const [prefsVersion, setPrefsVersion] = useState(0)
  const [pendingSalary, setPendingSalary] = useState(null) // { merchant } when the "salary arrived?" notification was tapped
  const backgroundedAt = useRef(null)
  const [away, setAway] = useState(false) // in the background, or back but the lock is not yet decided
  const fontsReady = useAppFonts()
  const [access, setAccess] = useState({ status: 'trial', trialDaysLeft: 30, hasAccess: true, enforced: false })

  const refreshAccess = useCallback(async () => setAccess(await getAccessState()), [])
  const bumpPrefs = useCallback(() => setPrefsVersion(v => v + 1), [])

  const restartOnboarding = useCallback(async () => {
    await resetSettings()
    setIsOnboarded(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const settings = await loadSettings()
      await loadCategories().catch(e => console.error('Could not load categories', e))
      applyRegionSettings({ region: settings.region || guessRegionId(Intl.DateTimeFormat().resolvedOptions().locale), currency: settings.currency, numberStyle: settings.numberStyle })
      if (settings.isOnboarded) await ensureTrialStarted()
      const nextAccess = await getAccessState()
      const mustLock = settings.isOnboarded && (await isLockActive())
      if (cancelled) return
      setLocked(mustLock)
      setIsOnboarded(settings.isOnboarded)
      setAccess(nextAccess)
      setIsReady(true)
    })()
    return () => { cancelled = true }
  }, [])

  // Everything that touches SMS only runs once the user has onboarded. Live messages arrive
  // through the SmsReceivedTask (index.js); here we only catch up on anything missed.
  useEffect(() => {
    if (!isReady || !isOnboarded) return
    ;(async () => {
      await registerBackgroundSync()
      await ensureNotificationSetup()
      if (await hasSmsPermission()) await syncInbox()
      await refreshNotificationCapture()
      await refreshReminders()
      await afterChange() // pair transfers, check budgets, refresh the widget
    })().catch(e => console.error('Startup tasks failed', e))
  }, [isReady, isOnboarded])

  // Replies typed into the "who was this to?" notification (live, or the one that launched the app).
  useEffect(() => {
    if (!isOnboarded) return undefined
    const process = async (response) => {
      try {
        if (await handleNotificationResponse(response)) {
          await Notifications.clearLastNotificationResponseAsync()
        } else if (response && response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
          const data = response.notification.request.content.data
          if (data && data.salaryMissing) {
            setPendingSalary({ merchant: data.merchant || '' })
            await Notifications.clearLastNotificationResponseAsync()
          }
        }
      } catch (e) {
        console.error('Notification reply failed', e)
      }
    }
    Notifications.getLastNotificationResponseAsync().then(process)
    const sub = Notifications.addNotificationResponseReceivedListener(process)
    return () => sub.remove()
  }, [isOnboarded])

  // Returning to the app: pick up missed SMS and re-check billing.
  useEffect(() => {
    if (!isOnboarded) return undefined
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return
      try {
        if (await hasSmsPermission()) await syncInbox()
        await refreshNotificationCapture()
        await refreshAccess()
      } catch (e) {
        console.error('Resume tasks failed', e)
      }
    })
    return () => sub.remove()
  }, [isOnboarded, refreshAccess])

  // Lock again when the app returns after more than 30 seconds in the background.
  useEffect(() => {
    if (!isOnboarded) return undefined
    const sub = AppState.addEventListener('change', async (state) => {
      if (state === 'background' || state === 'inactive') {
        if (backgroundedAt.current === null) backgroundedAt.current = Date.now()
        setAway(true)
        return
      }
      const since = backgroundedAt.current
      backgroundedAt.current = null
      if (state !== 'active') return
      if (shouldLockOnResume({ enabled: await isLockActive(), backgroundedAt: since })) setLocked(true)
      if (backgroundedAt.current === null) setAway(false) // not if the app left again meanwhile
    })
    return () => sub.remove()
  }, [isOnboarded])

  const clearPendingSalary = useCallback(() => setPendingSalary(null), [])
  useCaptureLink(isReady && isOnboarded && !locked && !away) // iPhone share-sheet Shortcut links
  usePendingCaptures(isReady && isOnboarded && !locked) // iPhone background action queue

  const ctx = useMemo(
    () => ({ access, refreshAccess, restartOnboarding, bumpPrefs, pendingSalary, clearPendingSalary }),
    [access, refreshAccess, restartOnboarding, bumpPrefs, pendingSalary, clearPendingSalary]
  )

  const showSplash = !isReady || !fontsReady
  let content
  if (showSplash) {
    content = <Splash />
  } else if (locked) {
    content = <LockScreen onUnlock={() => setLocked(false)} />
  } else if (!isOnboarded) {
    content = <Onboarding onComplete={async () => { await updateSettings({ isOnboarded: true }); setIsOnboarded(true); refreshAccess() }} />
  } else if (access.enforced && !access.hasAccess) {
    content = <Paywall />
  } else {
    content = <MainTabs navigationKey={prefsVersion} />
  }

  return (
    <ThemeProvider reloadKey={`${isReady}:${isOnboarded}:${prefsVersion}`}>
      <SafeAreaProvider>
        <Root>
          <AppStatusBar />
          <ErrorBoundary>
            <AppContext.Provider value={ctx}>{content}</AppContext.Provider>
          </ErrorBoundary>
        </Root>
      </SafeAreaProvider>
    </ThemeProvider>
  )
}
