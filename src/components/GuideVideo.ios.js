import React, { useState } from 'react'
import { View, Text, TouchableOpacity, useWindowDimensions } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'
import { Ionicons } from '@expo/vector-icons'
import { makeStyles, useTheme } from '../theme/ThemeContext'
import { Chip } from './ui'

// Bundled with the app, so it plays without the internet. The owner's own shortcuts and apps are blurred.
const SOURCE = require('../../assets/guide/ios-setup.mp4')

// Where each part starts in the video, in seconds. Re-check these if the video is replaced.
const PARTS = [
  { label: 'Shortcut', at: 0 },
  { label: 'Automation', at: 9 },
  { label: 'Finish', at: 82 },
  { label: 'Credited', at: 106 },
]

/** iPhone setup guide: a big play button, and one tap to jump to a part. */
export default function GuideVideo() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const [started, setStarted] = useState(false)
  const [part, setPart] = useState(0)
  const player = useVideoPlayer(SOURCE, (p) => { p.muted = true }) // no sound: leaves the user's music alone

  const playFrom = (index) => {
    setPart(index)
    setStarted(true)
    player.seekBy(PARTS[index].at - player.currentTime)
    player.play()
  }

  return (
    <View style={styles.wrap}>
      <View style={[styles.frame, { height: Math.round(height * 0.52) }]}>
        <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={started} />
        {started ? null : (
          <TouchableOpacity style={styles.cover} onPress={() => playFrom(0)} accessibilityRole="button" accessibilityLabel="Play the setup video, 2 minutes">
            <View style={styles.play}><Ionicons name="play" size={36} color={colors.onPrimary} /></View>
            <Text style={styles.coverText}>Watch (2 min)</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.parts}>
        {PARTS.map((p, i) => <Chip key={p.label} label={`${i + 1}. ${p.label}`} selected={started && part === i} onPress={() => playFrom(i)} />)}
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ colors, spacing, radius, type }) => ({
  wrap: { alignSelf: 'stretch', marginBottom: spacing.md },
  frame: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#121129' }, // the video's own background
  video: { flex: 1 },
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: spacing.md, backgroundColor: 'rgba(18,17,41,0.82)' },
  play: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  coverText: { ...type.bodyLargeBold, color: '#FFFFFF' },
  parts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.xs, marginTop: spacing.sm },
}))
