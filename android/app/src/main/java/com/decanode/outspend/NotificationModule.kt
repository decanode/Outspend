package com.decanode.outspend

import android.content.ComponentName
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.provider.Settings
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray

/** JS access to the notification capture: status, the system settings page, the durable queue and the app list. */
class NotificationModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "NotificationModule"

    @ReactMethod
    fun isListenerEnabled(promise: Promise) {
        try {
            promise.resolve(NotificationManagerCompat.getEnabledListenerPackages(reactContext).contains(reactContext.packageName))
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openListenerSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("E_NOTIFICATION_SETTINGS", "Could not open the settings page")
        }
    }

    /** Batches not yet saved: [{ batch, items: [json string] }]. Confirm each with ackBatch once saved. */
    @ReactMethod
    fun drainQueue(promise: Promise) {
        try {
            val result = Arguments.createArray()
            for ((name, lines) in NotificationQueue.drain(reactContext)) {
                val batch = Arguments.createMap()
                batch.putString("batch", name)
                val items = Arguments.createArray()
                lines.forEach { items.pushString(it) }
                batch.putArray("items", items)
                result.pushMap(batch)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("E_NOTIFICATION_QUEUE", "Could not read the queue")
        }
    }

    @ReactMethod
    fun ackBatch(batch: String, promise: Promise) {
        NotificationQueue.ack(reactContext, batch)
        promise.resolve(true)
    }

    @ReactMethod
    fun clearQueue(promise: Promise) {
        NotificationQueue.clear(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun getAllowlist(promise: Promise) {
        val array = Arguments.createArray()
        NotificationAllowlist.get(reactContext).forEach { array.pushString(it) }
        promise.resolve(array)
    }

    @ReactMethod
    fun setAllowlist(packages: ReadableArray, promise: Promise) {
        NotificationAllowlist.set(reactContext, (0 until packages.size()).mapNotNull { packages.getString(it) })
        promise.resolve(true)
    }

    /** Ask Android to reconnect the listener when the system dropped it (battery saver, an update). */
    @ReactMethod
    fun requestRebind(promise: Promise) {
        try {
            NotificationListenerService.requestRebind(ComponentName(reactContext, NotificationCaptureService::class.java))
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    private fun debuggable() = (reactContext.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    /** Debug builds only: raw captured notifications, for collecting real samples. Empty in a release build. */
    @ReactMethod
    fun getDebugLog(promise: Promise) {
        val array = Arguments.createArray()
        if (debuggable()) NotificationQueue.debugRead(reactContext).forEach { array.pushString(it) }
        promise.resolve(array)
    }

    @ReactMethod
    fun clearDebugLog(promise: Promise) {
        NotificationQueue.debugClear(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun isDebugBuild(promise: Promise) {
        promise.resolve(debuggable())
    }
}
