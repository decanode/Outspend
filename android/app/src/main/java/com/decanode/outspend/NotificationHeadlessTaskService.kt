package com.decanode.outspend

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Runs the JS task "NotificationCapturedTask" (registered in index.js), which saves the queued notifications. */
class NotificationHeadlessTaskService : HeadlessJsTaskService() {
    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        // The task carries no data: it reads the durable queue itself.
        return HeadlessJsTaskConfig("NotificationCapturedTask", Arguments.createMap(), 30000, true)
    }
}
