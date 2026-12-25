package io.github.kingbennet800.derp

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/** A backup file: your bookmarks, passwords, 2FA codes and a few settings,
 * locked with a passphrase (PBKDF2-SHA256, then AES-256-GCM). The format is
 * the reference's (tests/formats.py), so any Derp restores any Derp's. */
object BackupFormat {
    const val ITERATIONS = 600_000
    const val MIN_PASSPHRASE = 8
    private const val MIN_ITERATIONS = 1000
    private const val MAX_ITERATIONS = 10_000_000

    class Error(message: String) : Exception(message)

    private fun key(passphrase: String, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(passphrase.toCharArray(), salt, iterations, 256)
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    fun seal(
        payload: JSONObject,
        passphrase: String,
        iterations: Int = ITERATIONS,
        salt: ByteArray = ByteArray(16).also { SecureRandom().nextBytes(it) },
        iv: ByteArray = ByteArray(12).also { SecureRandom().nextBytes(it) },
    ): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key(passphrase, salt, iterations), "AES"), GCMParameterSpec(128, iv))
        val data = cipher.doFinal(payload.toString().toByteArray(Charsets.UTF_8))
        val b64 = Base64.getEncoder()
        return JSONObject()
            .put("derp", "backup")
            .put("v", 1)
            .put("kdf", JSONObject().put("name", "PBKDF2").put("hash", "SHA-256").put("iterations", iterations).put("salt", b64.encodeToString(salt)))
            .put("cipher", JSONObject().put("name", "AES-GCM").put("iv", b64.encodeToString(iv)))
            .put("data", b64.encodeToString(data))
            .toString()
    }

    /** What's in a backup; an [Error] if it isn't one, or the passphrase is wrong. */
    fun open(text: String, passphrase: String): JSONObject {
        val (salt, iv, data, iterations) = runCatching {
            val box = JSONObject(text)
            check(box.getString("derp") == "backup" && box.getInt("v") == 1)
            val kdf = box.getJSONObject("kdf")
            val cipher = box.getJSONObject("cipher")
            check(kdf.getString("name") == "PBKDF2" && cipher.getString("name") == "AES-GCM")
            val iterations = kdf.getInt("iterations")
            check(iterations in MIN_ITERATIONS..MAX_ITERATIONS)
            val b64 = Base64.getDecoder()
            Quad(b64.decode(kdf.getString("salt")), b64.decode(cipher.getString("iv")), b64.decode(box.getString("data")), iterations)
        }.getOrElse { throw Error("That isn’t a Derp backup.") }
        val plain = try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key(passphrase, salt, iterations), "AES"), GCMParameterSpec(128, iv))
            cipher.doFinal(data)
        } catch (e: AEADBadTagException) {
            throw Error("That passphrase doesn’t open this backup.")
        } catch (e: java.security.GeneralSecurityException) {
            throw Error("That passphrase doesn’t open this backup.")
        }
        return JSONObject(String(plain, Charsets.UTF_8))
    }

    private data class Quad(val salt: ByteArray, val iv: ByteArray, val data: ByteArray, val iterations: Int)
}

/** Making and restoring backups on this phone. */
class Backup(private val app: DerpApp) {
    class Restored(val bookmarks: Int, val logins: Int, val codes: Int)

    /** Everything a backup holds (read off the main thread, apart from settings). */
    fun gather(settings: JSONObject): JSONObject {
        val bookmarks = JSONArray()
        app.library.allBookmarks().filterKeys { Pairing.isWeb(it) }.forEach { (url, title) ->
            bookmarks.put(JSONObject().put("url", url).put("title", title))
        }
        val logins = JSONArray()
        app.logins.all().filter { Pairing.isWeb(it.origin) }.forEach {
            logins.put(JSONObject().put("origin", it.origin).put("realm", it.realm).put("form", it.form).put("username", it.username).put("password", it.password))
        }
        val codes = JSONArray()
        app.codes.all().forEach {
            codes.put(JSONObject().put("origin", it.origin).put("account", it.account).put("issuer", it.issuer).put("secret", it.secret)
                .put("digits", it.digits).put("period", it.period).put("algorithm", it.algorithm))
        }
        return JSONObject()
            .put("made", System.currentTimeMillis())
            .put("from", "android")
            .put("bookmarks", bookmarks)
            .put("logins", logins)
            .put("codes", codes)
            .put("settings", settings)
    }

    /** Adds what's missing and updates what changed; removes nothing. (Settings are the caller's.) */
    fun restore(payload: JSONObject): Restored {
        var bookmarks = 0
        var logins = 0
        var codes = 0
        val have = app.library.allBookmarks()
        payload.optJSONArray("bookmarks")?.let { list ->
            val marks = mutableListOf<Imports.Bookmark>()
            for (i in 0 until list.length()) {
                val mark = list.optJSONObject(i) ?: continue
                val url = mark.optString("url")
                if (Pairing.isWeb(url) && url !in have) marks += Imports.Bookmark(url, mark.optString("title").take(1000))
            }
            bookmarks = app.library.importBookmarks(marks.distinctBy { it.url })
        }
        val mine = app.logins.all().associateBy { Pairing.loginKey(it.origin, it.realm, it.username) }
        payload.optJSONArray("logins")?.let { list ->
            for (i in 0 until list.length()) {
                val l = list.optJSONObject(i) ?: continue
                val origin = Codes.siteOf(l.optString("origin")) ?: continue
                val password = l.optString("password")
                val username = l.optString("username")
                if (password.isEmpty() || password.length > 4096 || username.length > 4096) continue
                val realm = l.optString("realm").take(1000)
                if (mine[Pairing.loginKey(origin, realm, username)]?.password == password) continue
                runCatching { app.logins.put(Logins.Synced(origin, realm, l.optString("form").take(1000), username, password)) }
                    .onSuccess { logins++ }
            }
        }
        val myCodes = app.codes.all().associateBy { it.key }
        payload.optJSONArray("codes")?.let { list ->
            for (i in 0 until list.length()) {
                val c = list.optJSONObject(i) ?: continue
                val code = Codes.Code(
                    c.optString("origin"), c.optString("account").take(300), c.optString("issuer").take(300), c.optString("secret"),
                    c.optInt("digits", 6), c.optInt("period", 30), c.optString("algorithm", "SHA1"),
                )
                val now = Codes.siteOf(code.origin)?.let { myCodes["$it\n${code.account}"] }
                if (now != null && now.secret == code.secret && now.issuer == code.issuer && now.digits == code.digits &&
                    now.period == code.period && now.algorithm == code.algorithm
                ) continue
                runCatching { app.codes.put(code) }.onSuccess { codes++ }
            }
        }
        return Restored(bookmarks, logins, codes)
    }
}
