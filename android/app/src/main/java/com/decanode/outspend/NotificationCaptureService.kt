package com.decanode.outspend

import android.app.Notification
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import org.json.JSONObject

/**
 * Reads payment notifications from a short list of apps (see [NotificationAllowlist]), so small
 * UPI and card payments that no longer get an SMS are still recorded.
 *
 * What it does with a notification:
 *  - Any app that is not on the list is dropped on the first line, before anything is read.
 *  - Ongoing and group-summary notifications are skipped.
 *  - Only the title, text, big text, time and app are kept, in a private on-device queue
 *    ([NotificationQueue]). The queue is drained by the app and parsed on the phone.
 *  - Nothing is logged. There is no network code here.
 */
class NotificationCaptureService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val n = sbn ?: return
        val pkg = n.packageName ?: return
        if (pkg !in NotificationAllowlist.get(this)) return // first and cheapest check: ignore everyone else
        val notification = n.notification ?: return
        if (notification.flags and (Notification.FLAG_ONGOING_EVENT or Notification.FLAG_GROUP_SUMMARY) != 0) return

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString() ?: ""
        if (title.isBlank() && text.isBlank() && bigText.isBlank()) return

        // An app that sends more than payments: keep it only if it reads like a payment.
        if (pkg in NotificationAllowlist.MIXED && !NotificationAllowlist.looksLikePayment("$title $text $bigText")) return

        val item = JSONObject().apply {
            put("package", pkg)
            put("title", title)
            put("text", text)
            put("bigText", bigText)
            put("postTime", n.postTime)
        }
        try {
            NotificationQueue.append(this, item)
            if (isDebuggable()) NotificationQueue.debugAppend(this, item)
        } catch (e: Exception) {
            Log.w(TAG, "Could not queue a notification") // never the text itself
            return
        }
        wakeApp()
    }

    /** Ask the app to save what is queued. If Android refuses, the queue is drained when the app next opens. */
    private fun wakeApp() {
        try {
            val service = Intent(this, NotificationHeadlessTaskService::class.java)
            HeadlessJsTaskService.acquireWakeLockNow(this)
            startService(service)
        } catch (e: IllegalStateException) {
            Log.w(TAG, "Background start refused; the queue will be saved when the app opens")
        }
    }

    private fun isDebuggable() = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    companion object {
        private const val TAG = "OutspendNotif"
    }
}
