import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, AppState, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { Ionicons } from '@expo/vector-icons'
import html from '../../voyage/sceneHtml'
import { sceneConfigFrom, sceneSummary } from '../../voyage/sceneConfig'
import { makeStyles, useTheme } from '../../theme/ThemeContext'
import useReduceMotion from '../useReduceMotion'
import { buzz } from '../../services/Haptics'

const SOURCE = { html }
const SCENE_BG = '#121129'

const parseMessage = (raw) => {
  try {
    const m = JSON.parse(raw)
    if (m && typeof m === 'object' && !Array.isArray(m)) {
      const keys = Object.keys(m)
      if (keys.length === 1 && (m.type === 'ready' || m.type === 'cheer')) return { type: m.type }
      if (keys.length === 2 && m.type === 'done' && typeof m.name === 'string') return { type: 'done', name: m.name.slice(0, 40) }
    }
  } catch { /* ignore anything that is not ours */ }
  return null
}

const allowLoad = (request) => {
  const url = request && request.url
  return url === 'about:blank' || url === 'about:srcdoc' || (typeof url === 'string' && url.startsWith('data:text/html'))
}

/** The Voyage scene: the approved page in a sandboxed WebView. React Native sends config; only ready and cheer come back. */
const VoyageScene = React.forwardRef(function VoyageScene({ state, config, style, paused = false, onCheer, onReady, onDone }, ref) {
  const styles = useStyles()
  const { colors } = useTheme()
  const reduceMotion = useReduceMotion()
  const web = useRef(null)
  const ready = useRef(false)
  const sent = useRef(null) // the config last sent, so the same one is never sent twice (it would restart parts of the scene)
  const shown = useRef(new Animated.Value(0)).current // the scene stays hidden until its first real config is applied
  const [failed, setFailed] = useState(false)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active' || !AppState.currentState)

  const effective = useMemo(() => config || sceneConfigFrom(state, { reduceMotion }), [config, state, reduceMotion])
  const latest = useRef(effective)
  latest.current = effective
  const pausedNow = paused || !appActive
  const pausedRef = useRef(pausedNow)
  pausedRef.current = pausedNow

  const run = useCallback((js) => { if (web.current && ready.current) web.current.injectJavaScript(js) }, [])
  const push = useCallback((force) => {
    const text = JSON.stringify(latest.current)
    if (!force && text === sent.current) return
    sent.current = text
    run(`window.Voyage&&window.Voyage.set(${text});true;`)
  }, [run])
  const pushPause = useCallback(() => run(`window.Voyage&&window.Voyage.pause(${pausedRef.current ? 'true' : 'false'});true;`), [run])

  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  React.useImperativeHandle(ref, () => ({
    cheer: () => run('window.Voyage&&window.Voyage.cheer();true;'),
    // The scene answers with `done`. When it cannot run (not ready, failed), answer at once so nobody waits.
    ceremony: (name, opts) => {
      if (typeof name !== 'string') return
      if (!ready.current || !web.current) { if (onDoneRef.current) onDoneRef.current(name); return }
      run(`window.Voyage&&window.Voyage.ceremony(${JSON.stringify(name)},${JSON.stringify(opts && typeof opts === 'object' ? opts : {})});true;`)
    },
  }), [run])
  const reveal = useRef(null)
  useEffect(() => () => { if (reveal.current) clearTimeout(reveal.current) }, [])
  useEffect(() => { push(false) }, [effective, push])
  useEffect(() => { pushPause() }, [pausedNow, pushPause])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'))
    return () => sub.remove()
  }, [])

  const onMessage = (e) => {
    const msg = parseMessage(e && e.nativeEvent && e.nativeEvent.data)
    const type = msg && msg.type
    if (type === 'done') {
      if (onDone) onDone(msg.name)
    } else if (type === 'ready') {
      ready.current = true
      push(true)
      pushPause()
      // One beat for the first config to be drawn, so the default boat is never seen, then a soft fade in.
      reveal.current = setTimeout(() => Animated.timing(shown, { toValue: 1, duration: reduceMotion ? 0 : 300, useNativeDriver: true }).start(), 160)
      if (onReady) onReady()
    } else if (type === 'cheer') {
      buzz()
      if (onCheer) onCheer()
    }
  }
  const fail = () => { ready.current = false; sent.current = null; setFailed(true) }

  return (
    <View style={[styles.wrap, style]} accessible accessibilityRole="image" accessibilityLabel={sceneSummary(state)}>
      {failed ? (
        <View style={styles.fallback}>
          <View style={styles.circle}><Ionicons name="boat-outline" size={56} color={colors.primary} /></View>
        </View>
      ) : (
        <Animated.View style={[styles.web, { opacity: shown }]}>
        <WebView
          ref={web}
          source={SOURCE}
          originWhitelist={['about:blank']}
          javaScriptEnabled
          domStorageEnabled={false}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          setSupportMultipleWindows={false}
          cacheEnabled={false}
          mixedContentMode="never"
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          androidLayerType="hardware"
          onShouldStartLoadWithRequest={allowLoad}
          onMessage={onMessage}
          onError={fail}
          onHttpError={fail}
          onRenderProcessGone={fail}
          onContentProcessDidTerminate={fail}
          style={styles.web}
          containerStyle={styles.web}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        />
        </Animated.View>
      )}
    </View>
  )
})

export default VoyageScene

const useStyles = makeStyles(({ colors }) => ({
  wrap: { backgroundColor: SCENE_BG, overflow: 'hidden' },
  web: { flex: 1, backgroundColor: 'transparent' },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 112, height: 112, borderRadius: 56, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
}))
