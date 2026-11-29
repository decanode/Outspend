import { useEffect } from 'react'
import { Linking } from 'react-native'
import { parseCaptureUrl } from '../services/SharedCapture'
import { createLinkInbox } from '../services/CaptureLinkInbox'
import { offerToAdd } from './captureFlow'

const inbox = createLinkInbox(parseCaptureUrl, offerToAdd)
let initialHandled = false // getInitialURL keeps returning the launch link; handle it once

/**
 * Handle outspend://capture links (optional share-sheet Shortcut). It always listens, so a link that
 * arrives while the app is starting or locked waits until `enabled` (ready and unlocked).
 */
export default function useCaptureLink(enabled) {
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => inbox.receive(url))
    if (!initialHandled) {
      initialHandled = true
      Linking.getInitialURL().then(url => { if (url) inbox.receive(url) })
    }
    return () => sub.remove()
  }, [])

  useEffect(() => {
    inbox.setOpen(enabled)
    return () => inbox.setOpen(false)
  }, [enabled])
}
