package com.decanode.outspend

import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The backup's key derivation and encryption, done with the phone's own crypto instead of in JavaScript
 * (the JS engine has no JIT, so PBKDF2 and AES-GCM there take many seconds). Same algorithms and the
 * same file format as the JS version in services/BackupCrypto.js: PBKDF2-HMAC-SHA256 and AES-256-GCM.
 * Everything runs on one background thread; nothing is stored and nothing leaves the phone.
 */
class BackupCryptoModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    private val worker = Executors.newSingleThreadExecutor()

    override fun getName(): String = "BackupCryptoModule"

    private fun b64(s: String): ByteArray = Base64.decode(s, Base64.NO_WRAP)
    private fun b64(b: ByteArray): String = Base64.encodeToString(b, Base64.NO_WRAP)

    private fun run(promise: Promise, code: String, work: () -> String) {
        worker.execute {
            try {
                promise.resolve(work())
            } catch (e: Exception) {
                promise.reject(code, e.message, e)
            }
        }
    }

    /** PBKDF2-HMAC-SHA256, one 32-byte block. Inputs and the result are base64. */
    @ReactMethod
    fun pbkdf2(passwordB64: String, saltB64: String, iterations: Int, promise: Promise) {
        run(promise, "E_PBKDF2") {
            val password = b64(passwordB64)
            val mac = Mac.getInstance("HmacSHA256")
            // An empty passphrase is not a valid key spec, so it is padded the way HMAC itself would pad it.
            mac.init(SecretKeySpec(if (password.isEmpty()) ByteArray(1) else password, "HmacSHA256"))
            val salt = b64(saltB64)
            mac.update(salt)
            mac.update(byteArrayOf(0, 0, 0, 1))
            var u = mac.doFinal()
            val t = u.copyOf()
            for (i in 1 until iterations) {
                u = mac.doFinal(u)
                for (j in t.indices) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
            }
            b64(t)
        }
    }

    /** AES-256-GCM seal: returns ciphertext followed by the 16-byte tag, as noble does. */
    @ReactMethod
    fun seal(keyB64: String, nonceB64: String, aadB64: String, dataB64: String, promise: Promise) {
        run(promise, "E_SEAL") { gcm(Cipher.ENCRYPT_MODE, keyB64, nonceB64, aadB64, dataB64) }
    }

    /** AES-256-GCM open: fails if the tag does not match (wrong passphrase or damaged file). */
    @ReactMethod
    fun open(keyB64: String, nonceB64: String, aadB64: String, dataB64: String, promise: Promise) {
        run(promise, "E_OPEN") { gcm(Cipher.DECRYPT_MODE, keyB64, nonceB64, aadB64, dataB64) }
    }

    private fun gcm(mode: Int, keyB64: String, nonceB64: String, aadB64: String, dataB64: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(mode, SecretKeySpec(b64(keyB64), "AES"), GCMParameterSpec(128, b64(nonceB64)))
        val aad = b64(aadB64)
        if (aad.isNotEmpty()) cipher.updateAAD(aad)
        return b64(cipher.doFinal(b64(dataB64)))
    }
}
