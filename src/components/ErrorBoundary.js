import React from 'react'
import { View, Text } from 'react-native'
import { makeStyles } from '../theme/ThemeContext'
import { Button } from './ui'

const Fallback = ({ onRetry }) => {
  const styles = useStyles()
  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">Something went wrong</Text>
      <Text style={styles.sub}>Your data is safe on this device. Try again.</Text>
      <Button title="Try again" onPress={onRetry} />
    </View>
  )
}

/** Last line of defence: a render crash shows a recoverable screen instead of a white one. */
export default class ErrorBoundary extends React.Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error', error, info && info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return <Fallback onRetry={() => this.setState({ error: null })} />
  }
}

const useStyles = makeStyles(({ colors, spacing, type }) => ({
  container: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: spacing.xxl },
  title: { ...type.title, color: colors.ink, marginBottom: spacing.sm },
  sub: { ...type.bodyLarge, color: colors.mute, marginBottom: spacing.xxl },
}))
