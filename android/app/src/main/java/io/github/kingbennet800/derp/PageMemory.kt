package io.github.kingbennet800.derp

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** Page memory (desktop Derp's memory.js, in every web page with page.js as
 * its host): for each page, when you last looked, a short hash of each
 * paragraph (never the text) and how far you'd read, so it can show what's new
 * since you last looked and offer to pick up where you left off. On this phone
 * only, never for private tabs; at most [PAGES] pages, the longest unvisited
 * going first. Clearing browsing data clears it. */
class PageMemory(private val app: DerpApp) {
    private val file = File(app.filesDir, "page-memory.json")
    private val prefs = app.getSharedPreferences("browser", Context.MODE_PRIVATE)
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var pages: JSONObject? = null
    private var writing: ScheduledFuture<*>? = null

    /** Page memory on (what's new, where you left off); ⋮ → Page memory. */
    var enabled: Boolean
        get() = prefs.getBoolean("pageMemory", true)
        set(value) = prefs.edit().putBoolean("pageMemory", value).apply()

    fun get(key: String, done: (Any) -> Unit) = worker.execute {
        val record = load().optJSONObject(key)
        main.post { done(record ?: JSONObject.NULL) }
    }

    fun set(key: String, record: JSONObject) {
        if (!key.startsWith("page ") || key.length > 4096) return
        worker.execute {
            val all = load()
            all.put(key, record)
            if (all.length() > PAGES) {
                val oldest = all.keys().asSequence().toList()
                    .sortedBy { all.optJSONObject(it)?.optLong("seen") ?: 0L }
                    .take(all.length() - PAGES)
                oldest.forEach { all.remove(it) }
            }
            // Written a few seconds on, once for a burst of changes.
            if (writing?.isDone != false) writing = worker.schedule({ write() }, 3, TimeUnit.SECONDS)
        }
    }

    fun clear() = worker.execute {
        pages = JSONObject()
        writing?.cancel(false)
        file.delete()
    }

    private fun load(): JSONObject =
        pages ?: (runCatching { JSONObject(file.readText()) }.getOrNull() ?: JSONObject()).also { pages = it }

    private fun write() {
        val temp = File(file.path + ".tmp")
        temp.writeText(load().toString())
        temp.renameTo(file)
    }

    companion object {
        private const val PAGES = 500
    }
}
