package com.decanode.outspend

import android.content.Context
import org.json.JSONObject
import java.io.File

/**
 * A durable, file-backed queue for captured payment notifications, so nothing is lost while the
 * app (or its JS) is not running. One JSON object per line.
 *
 * Draining renames the queue to a batch of its own and returns the batch's lines. A batch is
 * deleted only when JS confirms it was saved ([ack]); an unconfirmed batch is returned again on
 * the next drain, and saving is idempotent. The files live in app-private storage and are never
 * logged or sent anywhere.
 */
object NotificationQueue {
    private const val DIR = "notification-capture"
    private const val QUEUE = "queue.jsonl"
    private const val BATCH_PREFIX = "batch-"
    private const val DEBUG = "debug.jsonl"
    private const val DEBUG_KEEP = 40
    private val lock = Any()

    private fun dir(context: Context): File = File(context.filesDir, DIR).apply { mkdirs() }

    fun append(context: Context, item: JSONObject) {
        synchronized(lock) {
            File(dir(context), QUEUE).appendText(item.toString() + "\n")
        }
    }

    /** Batches waiting to be saved: [(name, lines)]. Moves anything newly queued into a batch first. */
    fun drain(context: Context): List<Pair<String, List<String>>> {
        synchronized(lock) {
            val d = dir(context)
            val queue = File(d, QUEUE)
            if (queue.exists() && queue.length() > 0) {
                var stamp = System.currentTimeMillis()
                var target = File(d, "$BATCH_PREFIX$stamp.jsonl")
                while (target.exists()) { stamp++; target = File(d, "$BATCH_PREFIX$stamp.jsonl") }
                queue.renameTo(target)
            }
            return (d.listFiles { f -> f.name.startsWith(BATCH_PREFIX) } ?: emptyArray())
                .sortedBy { it.name }
                .map { it.name to it.readLines().filter { line -> line.isNotBlank() } }
        }
    }

    fun ack(context: Context, batch: String) {
        synchronized(lock) {
            // The name comes from JS: only a plain batch file name is accepted.
            if (!batch.startsWith(BATCH_PREFIX) || batch.contains('/') || batch.contains('\\')) return
            File(dir(context), batch).delete()
        }
    }

    /** "Delete all data": remove every queued notification and the debug log. */
    fun clear(context: Context) {
        synchronized(lock) {
            dir(context).listFiles()?.forEach { it.delete() }
        }
    }

    /** Debug builds only: the most recent notifications from listed apps, for collecting real samples. */
    fun debugAppend(context: Context, item: JSONObject) {
        synchronized(lock) {
            val file = File(dir(context), DEBUG)
            val lines = (if (file.exists()) file.readLines() else emptyList()) + item.toString()
            file.writeText(lines.takeLast(DEBUG_KEEP).joinToString("\n") + "\n")
        }
    }

    fun debugRead(context: Context): List<String> {
        synchronized(lock) {
            val file = File(dir(context), DEBUG)
            return if (file.exists()) file.readLines().filter { it.isNotBlank() } else emptyList()
        }
    }

    fun debugClear(context: Context) {
        synchronized(lock) { File(dir(context), DEBUG).delete() }
    }
}
