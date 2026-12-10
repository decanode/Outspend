package com.decanode.outspend

import android.content.Context
import org.json.JSONArray

/**
 * The apps whose notifications may be read. Everything else is ignored the moment it arrives.
 * The list is kept on the phone: the defaults below, or what the app saved with setAllowlist.
 * It is never fetched from anywhere.
 */
object NotificationAllowlist {
    private const val PREFS = "notification_capture"
    private const val KEY = "allowlist"

    // UPI apps.
    // TODO(verify): the bank app package names below are best guesses. Check each on a real phone
    // (adb shell pm list packages | grep <bank>) before relying on them.
    val DEFAULTS = listOf(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app", // PhonePe
        "net.one97.paytm", // Paytm
        "in.org.npci.upiapp", // BHIM
        "com.snapwork.hdfc", // HDFC Bank (verify)
        "com.csam.icici.bank.imobile", // ICICI iMobile (verify)
        "com.sbi.lotusintouch", // SBI YONO (verify)
        "com.sbi.SBIFreedomPlus", // SBI YONO Lite (verify)
        "com.axis.mobile", // Axis Bank (verify)
        "com.msf.kbank.mobile", // Kotak (verify)
        // Other UPI and wallet apps. They also send offers and orders, so they are in MIXED below.
        "com.dreamplug.androidapp", // CRED (verify)
        "com.myairtelapp", // Airtel Thanks (verify)
        "in.amazon.mShop.android.shopping", // Amazon, where Amazon Pay lives (verify)
        "com.mobikwik_new", // MobiKwik (verify)
        "com.freecharge.android", // Freecharge (verify)
    )

    /**
     * Apps that send plenty besides payments. Their notifications are kept only when the words look like
     * a payment (an amount plus a payment word); anything else is dropped before it is stored.
     * WhatsApp is deliberately NOT listed: it is a chat app, and reading it is out of proportion.
     */
    val MIXED = setOf(
        "com.dreamplug.androidapp",
        "com.myairtelapp",
        "in.amazon.mShop.android.shopping",
        "com.mobikwik_new",
        "com.freecharge.android",
    )

    private val AMOUNT = Regex("""(?:₹|rs\.?|inr)\s*\d""", RegexOption.IGNORE_CASE)
    private val PAYMENT_WORD = Regex("""\b(?:paid|sent|received|debited|credited|refund(?:ed)?|payment|transferred)\b""", RegexOption.IGNORE_CASE)

    /** For a MIXED app: does this look like a payment at all? Checked in memory only; nothing is kept if not. */
    fun looksLikePayment(text: String): Boolean = AMOUNT.containsMatchIn(text) && PAYMENT_WORD.containsMatchIn(text)

    fun get(context: Context): List<String> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return DEFAULTS
        return try {
            val array = JSONArray(raw)
            (0 until array.length()).map { array.getString(it) }
        } catch (e: Exception) {
            DEFAULTS
        }
    }

    fun set(context: Context, packages: List<String>) {
        val clean = packages.map { it.trim() }.filter { it.matches(Regex("[A-Za-z0-9._]{3,200}")) }.distinct()
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, JSONArray(clean).toString()).apply()
    }
}
