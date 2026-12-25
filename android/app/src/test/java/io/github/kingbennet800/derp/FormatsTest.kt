package io.github.kingbennet800.derp

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/** 2FA codes and backups match the reference (tests/formats.py), through
 * its vectors (tests/vectors/formats.json): the same codes, the same links
 * understood, and backups each opens the other's. */
class FormatsTest {
    private val vectors = JSONObject(
        listOf(File("../../tests/vectors/formats.json"), File("../tests/vectors/formats.json"), File("tests/vectors/formats.json"))
            .first { it.exists() }.readText(),
    )

    @Test
    fun totpCodes() {
        val list = vectors.getJSONArray("totp")
        for (i in 0 until list.length()) {
            val v = list.getJSONObject(i)
            assertEquals(
                "${v.getString("algorithm")} at ${v.getLong("time")}",
                v.getString("code"),
                Totp.code(v.getString("secret"), v.getLong("time"), v.getInt("digits"), v.getInt("period"), v.getString("algorithm")),
            )
        }
    }

    @Test
    fun otpauthLinks() {
        val list = vectors.getJSONArray("otpauth")
        for (i in 0 until list.length()) {
            val v = list.getJSONObject(i)
            val parsed = Totp.parseOtpauth(v.getString("link"))
            val want = v.optJSONObject("parsed")
            if (want == null) {
                assertNull(v.getString("link"), parsed)
                continue
            }
            requireNotNull(parsed) { v.getString("link") }
            assertEquals(want.getString("issuer"), parsed.issuer)
            assertEquals(want.getString("account"), parsed.account)
            assertEquals(want.getString("secret"), parsed.secret)
            assertEquals(want.getInt("digits"), parsed.digits)
            assertEquals(want.getInt("period"), parsed.period)
            assertEquals(want.getString("algorithm"), parsed.algorithm)
        }
    }

    @Test
    fun keys() {
        val list = vectors.getJSONArray("keys")
        for (i in 0 until list.length()) {
            val v = list.getJSONObject(i)
            assertEquals(v.getString("text"), if (v.isNull("secret")) null else v.getString("secret"), Totp.base32Secret(v.getString("text")))
        }
    }

    @Test
    fun backups() {
        val b = vectors.getJSONObject("backup")
        val payload = b.getJSONObject("payload")
        val opened = BackupFormat.open(b.getString("file"), b.getString("passphrase"))
        assertTrue(opened.similar(payload))
        try {
            BackupFormat.open(b.getString("file"), b.getString("wrong"))
            fail("the wrong passphrase opened it")
        } catch (e: BackupFormat.Error) {
            assertTrue(e.message!!.contains("passphrase"))
        }
        try {
            BackupFormat.open("{}", "anything")
            fail("that isn't a backup")
        } catch (e: BackupFormat.Error) {
            assertTrue(e.message!!.contains("isn’t a Derp backup"))
        }
        // (And its own opens; the reference opening it is tests/formats.py's.)
        val again = BackupFormat.seal(payload, b.getString("passphrase"), iterations = 1000)
        assertTrue(BackupFormat.open(again, b.getString("passphrase")).similar(payload))
    }

    @Test
    fun sites() {
        assertEquals("https://example.com", Codes.siteOf("https://Example.com:443/login?x=1"))
        assertEquals("http://127.0.0.1:8080", Codes.siteOf("http://127.0.0.1:8080/"))
        assertNull(Codes.siteOf("ftp://example.com/"))
        assertTrue(Codes.sameSite("https://example.com", "https://accounts.example.com/2fa"))
        assertTrue(Codes.sameSite("https://www.example.com", "https://example.com/"))
        assertTrue(!Codes.sameSite("https://example.com", "https://example.org/"))
        assertTrue(!Codes.sameSite("https://example.com", "https://notexample.com/"))
    }
}
