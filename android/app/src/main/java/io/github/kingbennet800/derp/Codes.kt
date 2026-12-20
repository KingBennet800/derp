package io.github.kingbennet800.derp

import android.content.ContentValues
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** 2FA codes (TOTP, RFC 6238), and the otpauth:// links sites show as QR
 * codes. The same as desktop Derp's (DerpCodes.sys.mjs) and the reference's
 * (tests/formats.py); FormatsTest checks them against tests/vectors. */
object Totp {
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    val ALGORITHMS = mapOf("SHA1" to "HmacSHA1", "SHA256" to "HmacSHA256", "SHA512" to "HmacSHA512")

    class Link(val issuer: String, val account: String, val secret: String, val digits: Int, val period: Int, val algorithm: String)

    /** A 2FA key as sites show it (spaces, dashes, lower case, padding or not), normalized; null if it isn't one. */
    fun base32Secret(text: String): String? {
        val clean = text.uppercase().filter { it != ' ' && it != '-' && it != '\t' }.trimEnd('=')
        if (clean.isEmpty() || clean.any { it !in ALPHABET }) return null
        // (Lengths base32 can't end on, like Python's decoder.)
        if (clean.length % 8 in setOf(1, 3, 6)) return null
        return clean.takeIf { decode(it).size >= 10 }
    }

    fun decode(secret: String): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        var buffer = 0
        var bits = 0
        for (ch in secret) {
            buffer = (buffer shl 5) or ALPHABET.indexOf(ch)
            bits += 5
            if (bits >= 8) {
                bits -= 8
                out.write((buffer shr bits) and 0xFF)
            }
        }
        return out.toByteArray()
    }

    /** The code for base32 [secret] at [at] (seconds). */
    fun code(secret: String, at: Long, digits: Int = 6, period: Int = 30, algorithm: String = "SHA1"): String {
        val mac = Mac.getInstance(ALGORITHMS.getValue(algorithm))
        mac.init(SecretKeySpec(decode(secret), mac.algorithm))
        val counter = at / period
        val hash = mac.doFinal(ByteArray(8) { ((counter shr (56 - 8 * it)) and 0xFF).toByte() })
        val offset = hash.last().toInt() and 0x0F
        val number = ((hash[offset].toInt() and 0x7F) shl 24) or ((hash[offset + 1].toInt() and 0xFF) shl 16) or
            ((hash[offset + 2].toInt() and 0xFF) shl 8) or (hash[offset + 3].toInt() and 0xFF)
        var mod = 1L
        repeat(digits) { mod *= 10 }
        return (number % mod).toString().padStart(digits, '0')
    }

    /** An otpauth://totp/… link, or null. */
    fun parseOtpauth(link: String): Link? {
        val uri = runCatching { URI(link.trim()) }.getOrNull() ?: return null
        if (uri.scheme?.lowercase() != "otpauth" || uri.rawAuthority?.lowercase() != "totp") return null
        val query = mutableMapOf<String, String>()
        for (part in uri.rawQuery.orEmpty().split('&', ';')) {
            if (part.isEmpty()) continue
            val name = decodeForm(part.substringBefore('='))
            val value = decodeForm(part.substringAfter('=', ""))
            // (Like Python's parse_qsl: empty values are left out; the last one wins.)
            if (value.isNotEmpty()) query[name] = value
        }
        val secret = base32Secret(query["secret"].orEmpty()) ?: return null
        val label = percentDecode(uri.rawPath.orEmpty().trimStart('/'))
        val (issuer, account) = if (':' in label) label.substringBefore(':') to label.substringAfter(':') else "" to label
        val digits = query["digits"]?.let { if (it.all(Char::isDigit)) it.toIntOrNull() else 6 } ?: 6
        val period = query["period"]?.let { if (it.all(Char::isDigit)) it.toIntOrNull() else 30 } ?: 30
        val algorithm = query["algorithm"]?.uppercase() ?: "SHA1"
        if (digits !in 6..8 || period !in 10..120 || algorithm !in ALGORITHMS) return null
        return Link((query["issuer"] ?: issuer).trim(), account.trim(), secret, digits, period, algorithm)
    }

    private fun decodeForm(text: String) = runCatching { URLDecoder.decode(text, "UTF-8") }.getOrDefault(text)

    /** %-decoding without + as a space (a path, like Python's unquote). */
    private fun percentDecode(text: String) = decodeForm(text.replace("+", "%2B"))
}

/** Your 2FA codes: a site, the account, and its key, which is encrypted with
 * the passwords' key in Android's keystore. Kept in the Library's database. */
class Codes(private val app: DerpApp) {
    class Code(
        val origin: String,
        val account: String,
        val issuer: String,
        val secret: String,
        val digits: Int,
        val period: Int,
        val algorithm: String,
        val added: Long = System.currentTimeMillis(),
    ) {
        val key get() = "$origin\n$account"
    }

    private val db get() = app.library.writableDatabase

    /** Every code, its key opened (those that can be). */
    fun all(): List<Code> {
        val codes = mutableListOf<Code>()
        app.library.readableDatabase.rawQuery(
            "SELECT origin, account, issuer, secret, digits, period, algorithm, added FROM codes ORDER BY added", null,
        ).use { c ->
            while (c.moveToNext()) {
                val secret = runCatching { Vault.open(c.getString(3)) }.getOrNull() ?: continue
                codes += Code(c.getString(0), c.getString(1), c.getString(2), secret, c.getInt(4), c.getInt(5), c.getString(6), c.getLong(7))
            }
        }
        return codes
    }

    /** Adds (or replaces) a code; throws if it isn't one. */
    fun put(code: Code): Code {
        val origin = requireNotNull(siteOf(code.origin)) { "That isn't a website" }
        val secret = requireNotNull(Totp.base32Secret(code.secret)) { "That isn't a 2FA key" }
        val clean = Code(
            origin,
            code.account.take(300),
            code.issuer.take(300),
            secret,
            code.digits.takeIf { it in 6..8 } ?: 6,
            code.period.takeIf { it in 10..120 } ?: 30,
            code.algorithm.takeIf { it in Totp.ALGORITHMS } ?: "SHA1",
            code.added,
        )
        val added = app.library.readableDatabase.rawQuery(
            "SELECT added FROM codes WHERE origin = ? AND account = ?", arrayOf(clean.origin, clean.account),
        ).use { if (it.moveToFirst()) it.getLong(0) else clean.added }
        db.insertWithOnConflict("codes", null, ContentValues().apply {
            put("origin", clean.origin)
            put("account", clean.account)
            put("issuer", clean.issuer)
            put("secret", Vault.seal(clean.secret))
            put("digits", clean.digits)
            put("period", clean.period)
            put("algorithm", clean.algorithm)
            put("added", added)
        }, android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE)
        return clean
    }

    /** Adds a code for [origin] from what you pasted or scanned: a key, or an otpauth:// link. */
    fun add(origin: String, text: String, account: String = ""): Code {
        val link = Totp.parseOtpauth(text)
        val secret = link?.secret ?: Totp.base32Secret(text) ?: throw IllegalArgumentException("That isn't a 2FA key")
        return put(Code(origin, account.ifBlank { link?.account.orEmpty() }, link?.issuer.orEmpty(), secret, link?.digits ?: 6, link?.period ?: 30, link?.algorithm ?: "SHA1"))
    }

    fun remove(origin: String, account: String) {
        db.delete("codes", "origin = ? AND account = ?", arrayOf(origin, account))
    }

    fun count(): Long = app.library.count("codes")

    /** The codes for now, without their keys: all of them, or the page at [url]'s site's. */
    fun now(url: String? = null): JSONArray {
        val seconds = System.currentTimeMillis() / 1000
        val list = JSONArray()
        all().filter { url == null || sameSite(it.origin, url) }.forEach {
            list.put(JSONObject()
                .put("origin", it.origin)
                .put("account", it.account)
                .put("issuer", it.issuer)
                .put("code", Totp.code(it.secret, seconds, it.digits, it.period, it.algorithm))
                .put("left", it.period - (seconds % it.period))
                .put("period", it.period))
        }
        return list
    }

    companion object {
        /** A web address's origin (scheme, host and port), or null. */
        fun siteOf(url: String): String? = runCatching {
            val uri = URI(url.trim())
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https" || uri.host.isNullOrEmpty()) return null
            val port = if (uri.port == -1 || (scheme == "http" && uri.port == 80) || (scheme == "https" && uri.port == 443)) "" else ":${uri.port}"
            "$scheme://${uri.host.lowercase()}$port"
        }.getOrNull()

        /** Whether a code for [origin] belongs on a page at [url]: the same site, or one of its own. */
        fun sameSite(origin: String, url: String): Boolean {
            val a = runCatching { URI(origin).host }.getOrNull()?.lowercase()?.removePrefix("www.") ?: return false
            val b = runCatching { URI(url).host }.getOrNull()?.lowercase()?.removePrefix("www.") ?: return false
            return a == b || a.endsWith(".$b") || b.endsWith(".$a")
        }
    }
}
