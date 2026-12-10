import { NativeModules, Platform } from 'react-native'

const { NotificationModule } = NativeModules

/** Android only. On iPhone, and where the module is missing, every call is a harmless no-op. */
export const isNotificationCaptureAvailable = Platform.OS === 'android' && !!NotificationModule

const safe = async (call, fallback) => {
  if (!isNotificationCaptureAvailable) return fallback
  try { return await call() } catch { return fallback }
}

export const isListenerEnabled = () => safe(() => NotificationModule.isListenerEnabled(), false)
export const openListenerSettings = () => safe(() => NotificationModule.openListenerSettings(), false)
export const requestRebind = () => safe(() => NotificationModule.requestRebind(), false)
export const getAllowlist = () => safe(() => NotificationModule.getAllowlist(), null)
export const setAllowlist = (packages) => safe(() => NotificationModule.setAllowlist(packages), false)
export const clearQueue = () => safe(() => NotificationModule.clearQueue(), false)
export const isDebugBuild = () => safe(() => NotificationModule.isDebugBuild(), false)
export const getDebugLog = () => safe(() => NotificationModule.getDebugLog(), [])
export const clearDebugLog = () => safe(() => NotificationModule.clearDebugLog(), false)

/** Batches waiting to be saved: [{ batch, items: [line] }]. Confirm each with ackBatch once saved. */
export const drainQueue = () => safe(() => NotificationModule.drainQueue(), [])
export const ackBatch = (batch) => safe(() => NotificationModule.ackBatch(batch), false)
