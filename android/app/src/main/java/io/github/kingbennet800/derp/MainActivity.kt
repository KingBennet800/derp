package io.github.kingbennet800.derp

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PersistableBundle
import android.os.SystemClock
import android.provider.MediaStore
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.util.Base64
import android.util.Log
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.AccelerateInterpolator
import android.view.animation.LinearInterpolator
import android.view.animation.OvershootInterpolator
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import com.caverock.androidsvg.SVG
import com.google.zxing.integration.android.IntentIntegrator
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.net.URL
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.StorageController
import org.json.JSONObject
import org.mozilla.geckoview.WebResponse
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

class MainActivity : Activity() {
    private val app get() = application as DerpApp
    private val browser get() = app.browser

    private lateinit var root: FrameLayout
    private lateinit var column: LinearLayout
    private lateinit var geckoView: GeckoView
    private lateinit var progress: ProgressLine
    private lateinit var bar: LinearLayout
    private lateinit var url: EditText
    private lateinit var avatar: ImageView
    private lateinit var avatarButton: FrameLayout
    private lateinit var menuButton: ImageButton
    private var tabsPanel: LinearLayout? = null
    private var palette = Palette.LIGHT
    private var fullScreen = false
    private var topInset = 0
    private var bottomInset = 0

    /** Tablets look like desktop Derp: a tab strip with folder tabs, and the
     * toolbar (with back, forward and reload) under it. Phones keep the
     * toolbar at the bottom, with a tabs button. */
    private val tablet get() = resources.configuration.smallestScreenWidthDp >= 600
    private var tabCount: TextView? = null
    private var strip: LinearLayout? = null
    private var stripTabs: LinearLayout? = null
    private var stripScroll: HorizontalScrollView? = null
    private var stripShown = ""
    private var back: ImageButton? = null
    private var forward: ImageButton? = null
    private var reload: ImageButton? = null
    /** The toolbar's icon buttons, recolored with the palette. */
    private val toolbarButtons = mutableListOf<ImageButton>()
    private val hairline get() = dp(1)
    private var permissionCallback: GeckoSession.PermissionDelegate.Callback? = null
    private var findBar: LinearLayout? = null
    private var findField: EditText? = null
    private var findCount: TextView? = null
    private var filesCallback: ((Int, Intent?) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        edgeToEdge()
        buildViews()
        browser.ui = this
        app.dork.listener = { runOnUiThread { paintAvatar() } }
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                if (!handleBack()) moveTaskToBack(true)
            }
        }
        // Android rebuilt this window after ending Derp in the background (or you
        // came back from Recents): the link it first opened with was opened then.
        val relaunched = savedInstanceState != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        val status = isInstallStatus(intent)
        if (status && !relaunched) installStatus(intent)
        browser.start(if (relaunched || status) null else intent)
        render()
        // A fresh window (not one Android rebuilt, say for rotating the phone).
        if (savedInstanceState == null) {
            root.postDelayed({ maybeFlurry(1) }, 1200)
            root.postDelayed({ showWhatsNew(WhatsNew.since(this, app.dork.made)) }, 1500)
        }
    }

    /** Every time Derp comes to the screen, it looks for a newer Derp (at most once an hour). */
    override fun onResume() {
        super.onResume()
        Updater.check(this, manual = false)
        root.removeCallbacks(sweep)
        root.postDelayed(sweep, SWEEP)
        app.pairing.resumed()
        val away = if (awayAt == 0L) 0L else SystemClock.elapsedRealtime() - awayAt
        root.post { petResume(away) }
    }

    /** Memory Saver looks over your tabs every few minutes while Derp is on screen. */
    private val sweep = object : Runnable {
        override fun run() {
            browser.sleepIdleTabs()
            root.postDelayed(this, SWEEP)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (isInstallStatus(intent)) return installStatus(intent)
        setIntent(intent)
        closeTabs()
        browser.handle(intent)
    }

    override fun onPause() {
        awayAt = SystemClock.elapsedRealtime()
        root.removeCallbacks(sweep)
        app.pairing.paused()
        browser.save()
        super.onPause()
    }

    override fun onDestroy() {
        if (browser.ui === this) browser.ui = null
        geckoView.releaseSession()
        super.onDestroy()
    }

    @Deprecated("Android 13+ uses the back callback registered in onCreate")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (!handleBack()) super.onBackPressed()
    }

    private fun handleBack(): Boolean {
        val tab = browser.current
        return when {
            fullScreen -> {
                tab?.session?.exitFullScreen()
                true
            }
            finding -> {
                closeFind()
                true
            }
            tabsPanel != null -> {
                closeTabs()
                true
            }
            url.hasFocus() -> {
                url.clearFocus()
                hideKeyboard()
                true
            }
            tab?.canGoBack == true -> {
                tab.session.goBack()
                true
            }
            else -> false
        }
    }

    // ── Layout ─────────────────────────────────────────────────────────────

    private fun edgeToEdge() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
    }

    private fun buildViews() {
        root = FrameLayout(this)
        column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        geckoView = GeckoView(this)
        progress = ProgressLine(this, lineAtTop = !tablet)

        bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            if (tablet) setPadding(dp(6), dp(4), dp(6), dp(4)) else setPadding(dp(6), dp(6), dp(2), dp(6))
        }
        if (tablet) {
            val buttons = listOf(
                toolbarButton(R.drawable.ic_back, "Back") { browser.current?.session?.goBack() },
                toolbarButton(R.drawable.ic_forward, "Forward") { browser.current?.session?.goForward() },
                toolbarButton(R.drawable.ic_reload, "Reload") {
                    val tab = browser.current ?: return@toolbarButton
                    if (tab.progress < 100) tab.session.stop() else tab.session.reload()
                },
            )
            buttons.forEach { bar.addView(it, LinearLayout.LayoutParams(dp(40), dp(40))) }
            back = buttons[0]
            forward = buttons[1]
            reload = buttons[2]
        }
        url = EditText(this).apply {
            id = View.generateViewId()
            contentDescription = "Address bar"
            setSingleLine()
            textSize = 15f
            setPadding(dp(14), 0, dp(14), 0)
            gravity = Gravity.CENTER_VERTICAL
            imeOptions = EditorInfo.IME_ACTION_GO or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
            setSelectAllOnFocus(true)
            ellipsize = TextUtils.TruncateAt.END
            compoundDrawablePadding = dp(10)
            hint = "Search or enter address"
            setOnEditorActionListener { _, action, event ->
                val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
                if (action == EditorInfo.IME_ACTION_GO || enter) {
                    go(text.toString())
                    true
                } else false
            }
            setOnFocusChangeListener { _, focused ->
                val tab = browser.current
                setText(if (tab == null) "" else if (focused) browser.address(tab) else browser.display(tab))
                if (focused) selectAll()
                paintUrl()
            }
        }
        url.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun afterTextChanged(s: Editable?) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                // A character or two typed (not the whole address set at once).
                if (count in 1..2 && url.hasFocus()) sparks()
            }
        })
        bar.addView(url, LinearLayout.LayoutParams(0, dp(if (tablet) 40 else 44), 1f).apply {
            if (tablet) marginStart = dp(6)
        })

        avatar = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) = outline.setOval(0, 0, view.width, view.height)
            }
            clipToOutline = true
        }
        avatarButton = FrameLayout(this).apply {
            contentDescription = "Your dork"
            isClickable = true
            setOnClickListener {
                closeTabs()
                browser.openDork()
            }
            addView(avatar, FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER))
        }

        if (!tablet) {
            val count = TextView(this).apply {
                gravity = Gravity.CENTER
                textSize = 11f
                typeface = MEDIUM
            }
            tabCount = count
            val tabsButton = FrameLayout(this).apply {
                id = View.generateViewId()
                contentDescription = "Tabs"
                isClickable = true
                setOnClickListener { if (tabsPanel == null) openTabs() else closeTabs() }
                addView(count, FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER))
            }
            bar.addView(tabsButton, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginStart = dp(4) })
            bar.addView(avatarButton, LinearLayout.LayoutParams(dp(44), dp(44)))
        }
        menuButton = toolbarButton(R.drawable.ic_menu, "Menu") { showMenu() }
        bar.addView(menuButton, LinearLayout.LayoutParams(dp(if (tablet) 40 else 44), dp(if (tablet) 40 else 44)))

        // Phones: page, then the toolbar at the bottom. Tablets: tab strip and toolbar on top.
        val page = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        val line = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2))
        val toolbar = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        val find = buildFindBar()
        if (tablet) {
            column.addView(buildStrip(), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)))
            column.addView(bar, toolbar)
            column.addView(find, toolbar)
            column.addView(progress, line)
            column.addView(geckoView, page)
        } else {
            column.addView(geckoView, page)
            column.addView(progress, line)
            column.addView(bar, toolbar)
            column.addView(find, toolbar)
        }
        root.addView(column, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        root.setOnApplyWindowInsetsListener { _, insets ->
            val sides = if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
                intArrayOf(i.left, i.top, i.right, i.bottom)
            } else {
                @Suppress("DEPRECATION")
                intArrayOf(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            topInset = sides[1]
            bottomInset = sides[3]
            if (fullScreen) column.setPadding(0, 0, 0, 0) else column.setPadding(sides[0], sides[1], sides[2], sides[3])
            tabsPanel?.setPadding(sides[0], sides[1], sides[2], sides[3])
            if (Build.VERSION.SDK_INT >= 30) WindowInsets.CONSUMED else insets
        }
    }

    /** Find in page: it takes the toolbar's place while you look for words. */
    private fun buildFindBar(): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            visibility = View.GONE
            if (tablet) setPadding(dp(6), dp(4), dp(6), dp(4)) else setPadding(dp(6), dp(6), dp(2), dp(6))
        }
        val field = EditText(this).apply {
            contentDescription = "Find in page"
            hint = "Find in page"
            setSingleLine()
            textSize = 15f
            setPadding(dp(14), 0, dp(14), 0)
            gravity = Gravity.CENTER_VERTICAL
            imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            inputType = android.text.InputType.TYPE_CLASS_TEXT
            setOnEditorActionListener { _, _, _ ->
                findAgain(backwards = false)
                true
            }
        }
        field.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun afterTextChanged(s: Editable?) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                if (field.hasFocus()) findText(s?.toString().orEmpty())
            }
        })
        row.addView(field, LinearLayout.LayoutParams(0, dp(if (tablet) 40 else 44), 1f))
        val count = TextView(this).apply {
            textSize = 13f
            setPadding(dp(10), 0, dp(4), 0)
        }
        row.addView(count)
        row.addView(toolbarButton(R.drawable.ic_up, "Previous match") { findAgain(backwards = true) }, LinearLayout.LayoutParams(dp(40), dp(40)))
        row.addView(toolbarButton(R.drawable.ic_down, "Next match") { findAgain(backwards = false) }, LinearLayout.LayoutParams(dp(40), dp(40)))
        row.addView(toolbarButton(R.drawable.ic_close, "Close find in page") { closeFind() }, LinearLayout.LayoutParams(dp(40), dp(40)))
        findBar = row
        findField = field
        findCount = count
        return row
    }

    /** The tablet tab strip: your tabs and a new tab button, and your dork in the corner. */
    private fun buildStrip(): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(6), 0, 0, 0)
        }
        val scroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            addView(row, ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        val strip = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(scroll, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
            addView(avatarButton, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(4) })
        }
        this.strip = strip
        stripTabs = row
        stripScroll = scroll
        return strip
    }

    /** A round icon button in desktop Derp's style, colored for [colors]. */
    private fun iconButton(icon: Int, description: String, colors: Palette = palette, onClick: () -> Unit) = ImageButton(this).apply {
        setImageResource(icon)
        contentDescription = description
        scaleType = ImageView.ScaleType.CENTER
        setOnClickListener { onClick() }
        paintButton(this, colors)
    }

    /** A toolbar button: recolored whenever the palette changes. */
    private fun toolbarButton(icon: Int, description: String, onClick: () -> Unit) =
        iconButton(icon, description, palette, onClick).also { toolbarButtons += it }

    private fun paintButton(button: ImageButton, colors: Palette) {
        button.imageTintList = ColorStateList.valueOf(colors.icon)
        button.background = roundRipple(colors.press, dp(2))
    }

    private fun enable(button: ImageButton?, on: Boolean) {
        button ?: return
        button.isEnabled = on
        button.alpha = if (on) 1f else 0.4f
    }

    // ── Showing tabs ───────────────────────────────────────────────────────

    fun showTab(tab: Tab) {
        if (geckoView.session !== tab.session) {
            closeFind()
            geckoView.releaseSession()
            geckoView.coverUntilFirstPaint(Palette.of(this, tab.private).content)
            geckoView.setSession(tab.session)
        }
        render()
    }

    fun detachTab() {
        geckoView.releaseSession()
    }

    fun onTabsChanged() = render()

    fun onTabChanged(tab: Tab) {
        if (tab === browser.current) render() else fillStrip()
        tabsPanel?.let { fillTabs(it) }
    }

    /** Everything in the toolbar, from the current tab. */
    private fun render() {
        val tab = browser.current
        palette = Palette.of(this, tab?.private == true)
        root.setBackgroundColor(if (tablet) palette.frame else palette.toolbar)
        strip?.background = stripBackground(palette.frame, palette.line, hairline)
        bar.setBackgroundColor(palette.toolbar)
        progress.setColors(palette.contentLine, palette.toolbar)
        progress.rainbow = Gag.RAINBOW.on(this)
        progress.setBusy((tab?.progress ?: 100) < 100)
        snailCheck((tab?.progress ?: 100) < 100)
        toolbarButtons.forEach { paintButton(it, palette) }
        avatarButton.background = roundRipple(palette.press, dp(4))

        enable(back, tab?.canGoBack == true)
        enable(forward, tab?.canGoForward == true)
        val loading = (tab?.progress ?: 100) < 100
        reload?.setImageResource(if (loading) R.drawable.ic_stop else R.drawable.ic_reload)
        reload?.contentDescription = if (loading) "Stop" else "Reload"

        findBar?.setBackgroundColor(palette.toolbar)
        findField?.apply {
            setTextColor(palette.text)
            setHintTextColor(palette.dim)
            highlightColor = (palette.accent and 0xFFFFFF) or 0x55000000
            background = rounded(palette.fieldFocus, dpf(if (tablet) 20 else 22), (resources.displayMetrics.density * 1.5f).toInt(), palette.accent)
        }
        findCount?.setTextColor(palette.dim)

        paintUrl()
        url.setTextColor(palette.text)
        url.setHintTextColor(palette.dim)
        url.highlightColor = (palette.accent and 0xFFFFFF) or 0x55000000
        if (!url.hasFocus()) url.setText(tab?.let { browser.display(it) } ?: "")
        // Private tabs wear the mask; otherwise a quiet search glyph marks the address bar.
        val glyph = getDrawable(if (tab?.private == true) R.drawable.ic_mask else R.drawable.ic_search)?.mutate()?.apply {
            setTint(if (tab?.private == true) palette.accent else palette.dim)
            setBounds(0, 0, dp(18), dp(18))
        }
        url.setCompoundDrawablesRelative(glyph, null, null, null)

        tabCount?.let {
            val count = browser.tabs.size
            it.text = if (count > 99) ":D" else count.toString()
            it.setTextColor(palette.icon)
            it.background = rounded(Color.TRANSPARENT, dpf(5), (resources.displayMetrics.density * 1.5f).toInt(), palette.icon)
            (it.parent as View).background = roundRipple(palette.press, dp(2))
        }
        paintAvatar()
        fillStrip()
        systemBarIcons(palette.dark)
    }

    /** No pill at rest, like desktop Derp; it fills in with an accent ring while you type. */
    private fun paintUrl() {
        val radius = dpf(if (tablet) 20 else 22)
        url.background = if (url.hasFocus()) {
            rounded(palette.fieldFocus, radius, (resources.displayMetrics.density * 1.5f).toInt(), palette.accent)
        } else {
            rounded(Color.TRANSPARENT, radius)
        }
    }

    /** The tablet tab strip, rebuilt when a tab's title, address or place changes. */
    private fun fillStrip() {
        val row = stripTabs ?: return
        val shown = browser.tabs.joinToString("\n") {
            "${System.identityHashCode(it)} ${it.private} ${it === browser.current} ${it.asleep} ${browser.display(it)} ${it.title}"
        } + palette.hashCode()
        if (shown == stripShown) return
        stripShown = shown
        row.removeAllViews()

        // Tabs share the room up to desktop's tab width; past that the strip scrolls.
        val foot = dp(10)
        val room = resources.displayMetrics.widthPixels - dp(6 + 48 + 44)
        val body = (room / maxOf(1, browser.tabs.size) - foot).coerceIn(dp(112), dp(232))
        var front: View? = null
        browser.tabs.forEachIndexed { i, tab ->
            val selected = tab === browser.current
            val title = tabTitle(tab)
            val view = FolderTab(this, foot).apply {
                paint(selected, palette.toolbar, palette.line, hairline)
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(foot + dp(10), dp(6), foot + dp(2), 0)
                contentDescription = title
                setOnClickListener { browser.select(tab) }
                if (tab.asleep) alpha = ASLEEP
            }
            view.addView(ImageView(this).apply { tabIcon(this, tab, palette) }, LinearLayout.LayoutParams(dp(16), dp(16)))
            view.addView(TextView(this).apply {
                text = title
                textSize = 14f
                setTextColor(if (selected) palette.text else palette.dim)
                typeface = if (selected) MEDIUM else Typeface.DEFAULT
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(8) })
            if (selected) {
                lateinit var close: ImageButton
                close = iconButton(R.drawable.ic_close, "Close tab") {
                    ghostFrom(close)
                    browser.close(tab)
                }.apply {
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    setPadding(dp(7), dp(7), dp(7), dp(7))
                    background = roundRipple(palette.press, 0)
                }
                view.addView(close, LinearLayout.LayoutParams(dp(30), dp(30)))
                front = view
            }
            row.addView(view, LinearLayout.LayoutParams(body + 2 * foot, ViewGroup.LayoutParams.MATCH_PARENT).apply {
                if (i > 0) marginStart = -foot
            })
        }
        row.addView(iconButton(R.drawable.ic_plus, "Open a new tab") { browser.newTab(null) },
            LinearLayout.LayoutParams(dp(36), dp(36)).apply {
                gravity = Gravity.CENTER_VERTICAL
                topMargin = dp(3)
            })
        // Keep the tab in front in view.
        front?.let { tab ->
            val scroll = stripScroll ?: return@let
            scroll.post {
                when {
                    tab.left < scroll.scrollX -> scroll.smoothScrollTo(tab.left, 0)
                    tab.right > scroll.scrollX + scroll.width -> scroll.smoothScrollTo(tab.right - scroll.width, 0)
                }
            }
        }
    }

    /** A tab's title; tabs Memory Saver has put to sleep snore, with Sleepy tabs on. */
    private fun tabTitle(tab: Tab): String {
        val title = tab.title.ifBlank { browser.display(tab).ifBlank { "New tab" } }
        return if (tab.asleep && Gag.SLEEPY.on(this)) "💤 $title" else title
    }

    /** A tab's icon: Derp's logo on Derp's pages, the mask for private tabs, a globe for websites. */
    private fun tabIcon(view: ImageView, tab: Tab, colors: Palette) {
        when {
            tab.private -> {
                view.setImageResource(R.drawable.ic_mask)
                view.imageTintList = ColorStateList.valueOf(if (colors.dark) Palette.PRIVATE.accent else VIOLET)
            }
            browser.display(tab).isBlank() -> view.setImageResource(R.drawable.derp_logo)
            else -> {
                view.setImageResource(R.drawable.ic_globe)
                view.imageTintList = ColorStateList.valueOf(colors.dim)
            }
        }
    }

    private fun paintAvatar() {
        val dork = app.dork.avatar(dp(64))
        if (dork != null) avatar.setImageBitmap(dork) else avatar.setImageResource(R.drawable.derp_logo)
    }

    private fun systemBarIcons(dark: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            @Suppress("DEPRECATION")
            val flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility =
                if (dark) window.decorView.systemUiVisibility and flags.inv() else window.decorView.systemUiVisibility or flags
        }
    }

    // ── Address bar ────────────────────────────────────────────────────────

    private fun go(text: String) {
        val tab = browser.current ?: return
        if (text.isBlank() || duckBusy) return
        if (duckMode && Random.nextInt(10) == 0) return duck(text)
        url.clearFocus()
        hideKeyboard()
        browser.load(tab, browser.toUrl(text))
    }

    fun focusUrl() {
        url.requestFocus()
        getSystemService(InputMethodManager::class.java)?.showSoftInput(url, InputMethodManager.SHOW_IMPLICIT)
    }

    private fun hideKeyboard() {
        getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(url.windowToken, 0)
    }

    // ── Duck mode ──────────────────────────────────────────────────────────

    /** Duck mode, a joke setting (off by default, in ⋮ → Just for fun): 1 in 10
     * times you press Enter in the address bar, a duck waddles along it and eats
     * what you typed instead. Desktop Derp has the same duck. */
    private val duckMode get() = Gag.DUCK.on(this)
    private var duckBusy = false

    private fun duck(text: String) {
        duckBusy = true
        val size = dp(26)
        val duck = ImageView(this).apply { setImageResource(R.drawable.ic_duck) }
        val quack = TextView(this).apply {
            this.text = "Quack!"
            textSize = 13f
            typeface = MEDIUM
            setTextColor(Color.parseColor("#3A2A00"))
            background = rounded(Color.parseColor("#FFD43B"), dpf(8))
            setPadding(dp(8), dp(2), dp(8), dp(2))
            alpha = 0f
        }
        root.addView(duck, FrameLayout.LayoutParams(size, size))
        root.addView(quack, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // The duck stands at the end of what's left of the text.
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val fieldAt = IntArray(2).also { url.getLocationInWindow(it) }
        val left = (fieldAt[0] - rootAt[0]).toFloat()
        val end = left + url.width - url.compoundPaddingRight - size
        fun at(kept: Int) = minOf(end, left + url.compoundPaddingLeft - url.scrollX + url.paint.measureText(text, 0, kept))
        duck.translationY = (fieldAt[1] - rootAt[1] + (url.height - size) / 2 - dp(2)).toFloat()
        quack.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED)
        quack.translationY = duck.translationY + (size - quack.measuredHeight) / 2
        // The hint would show through the duck once the field is empty.
        val hint = url.hint
        url.hint = null

        val walk = minOf(2400L, 900L + text.length * 45L)
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = walk
            interpolator = LinearInterpolator()
            addUpdateListener {
                val t = it.animatedFraction
                val kept = (text.length * (1 - t)).roundToInt()
                url.setText(text.substring(0, kept))
                url.setSelection(kept)
                duck.translationX = at(kept)
                duck.rotation = 9f * sin(t * walk / 220f * PI.toFloat())
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    url.setText("")
                    duck.rotation = 0f
                    quack.translationX = duck.translationX + size + dp(4)
                    quack.animate().alpha(1f).setDuration(160).start()
                    duck.animate().translationYBy(-dpf(5)).setDuration(150)
                        .withEndAction { duck.animate().translationYBy(dpf(5)).setDuration(150).start() }.start()
                    root.postDelayed({
                        root.removeView(duck)
                        root.removeView(quack)
                        url.hint = hint
                        duckBusy = false
                    }, 1100)
                }
            })
            start()
        }
    }

    // ── Just for fun ───────────────────────────────────────────────────────

    /** The gags' switches, each with a line about what it does. */
    private fun justForFun() {
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(8), dp(4), dp(8), 0)
        }
        for (gag in Gag.values()) {
            val toggle = Switch(this).apply {
                isChecked = gag.on(this@MainActivity)
                isClickable = false
                isFocusable = false
            }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                contentDescription = gag.title
                setPadding(dp(16), dp(10), dp(12), dp(10))
                background = rowRipple(0x24808080, dpf(12))
                setOnClickListener {
                    toggle.isChecked = !toggle.isChecked
                    gag.set(this@MainActivity, toggle.isChecked)
                }
            }
            val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            words.addView(TextView(this).apply {
                text = gag.title
                textSize = 16f
                typeface = MEDIUM
            })
            words.addView(TextView(this).apply {
                text = gag.about
                textSize = 13f
                alpha = 0.7f
            })
            row.addView(words, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(12) })
            row.addView(toggle)
            list.addView(row)
        }
        // The title stays put above the switches, which scroll on small screens.
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(TextView(this@MainActivity).apply {
                text = "Just for fun"
                textSize = 20f
                typeface = MEDIUM
                setPadding(dp(24), dp(20), dp(24), dp(8))
            })
            addView(
                ScrollView(this@MainActivity).apply { addView(list) },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
            )
        }
        AlertDialog.Builder(this)
            .setView(panel)
            .setPositiveButton("Done", null)
            .show()
    }

    // Snail mode: a page loading for 3 seconds gets a snail on the loading bar.
    private var snail: ImageView? = null
    private var loadingNow = false
    private val slowPage = Runnable { if (loadingNow && snail == null && !fullScreen && Gag.SNAIL.on(this)) snailCrawl() }

    private fun snailCheck(loading: Boolean) {
        if (loading == loadingNow) return
        loadingNow = loading
        root.removeCallbacks(slowPage)
        if (loading) {
            root.postDelayed(slowPage, 3000)
        } else {
            snailAway()
            maybeHiccup()
        }
    }

    private fun snailCrawl() {
        val size = dp(24)
        val view = ImageView(this).apply { setImageResource(R.drawable.ic_snail) }
        root.addView(view, FrameLayout.LayoutParams(size, size))
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val lineAt = IntArray(2).also { progress.getLocationInWindow(it) }
        // Its body (the bottom fifth of the drawing is empty) rests on the line.
        val line = lineAt[1] - rootAt[1] + if (tablet) progress.height else 0
        view.translationY = (line - size * 26 / 32).toFloat()
        view.translationX = (column.paddingLeft + dp(6)).toFloat()
        view.animate()
            .translationX((root.width - column.paddingRight - size - dp(6)).toFloat())
            .setDuration(45_000)
            .setInterpolator(LinearInterpolator())
            .start()
        snail = view
        Log.d("Derp", "A snail is crawling")
    }

    /** The page is there: off the snail zooms. */
    private fun snailAway() {
        val view = snail ?: return
        snail = null
        view.animate().cancel()
        view.animate()
            .translationX((root.width + dp(30)).toFloat())
            .alpha(0f)
            .setDuration(450)
            .setInterpolator(AccelerateInterpolator())
            .withEndAction { root.removeView(view) }
            .start()
    }

    /** Peekaboo: a new blank tab now and then (1 in 6) gets a visit from your dork. */
    fun onBlankTab() {
        if (Gag.PEEKABOO.on(this) && ValueAnimator.areAnimatorsEnabled() && Random.nextInt(6) == 0) root.post { peek() }
        root.post { maybeFlurry(5) }
    }

    /** Seasons: 1 in [chance] times, the season drifts down over the page. */
    private fun maybeFlurry(chance: Int) {
        if (!Gag.SEASONS.on(this) || !ValueAnimator.areAnimatorsEnabled() || Random.nextInt(chance) != 0) return
        val art = Seasons.art(this, dp(32))
        if (art.isEmpty()) return
        root.addView(Flurry(this, art, dpf(260)), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        Log.d("Derp", "Seasons: ${Seasons.of(java.time.LocalDate.now())}")
    }

    // ── Dork pet ───────────────────────────────────────────────────────────

    /** When Derp went off the screen (0: it hasn't). */
    private var awayAt = 0L

    /** Back on the screen: today's a day together (maybe with an outfit to
     * show), and after a while away your dork has napped: it wakes up. */
    private fun petResume(away: Long) {
        val pet = Pet(this)
        if (!pet.on) return
        if (away >= NAP && ValueAnimator.areAnimatorsEnabled()) wakeUp()
        pet.count()?.let { announce(it) }
    }

    /** Your dork shows sleepy for a moment, then hops awake. */
    private fun wakeUp() {
        val sleepy = app.dork.sleepy(dp(64)) ?: return
        avatar.setImageBitmap(sleepy)
        avatar.postDelayed({
            paintAvatar()
            avatar.animate().translationY(-dpf(6)).setDuration(160).withEndAction {
                avatar.animate().translationY(0f).setDuration(280).setInterpolator(OvershootInterpolator(3f)).start()
            }.start()
        }, 1200)
        Log.d("Derp", "Your dork woke up")
    }

    /** "Bloop unlocked a crown!", with Try it on (the dork editor, wearing it). */
    private fun announce(unlock: Pet.Unlock) {
        val name = app.dork.json?.optString("name").orEmpty().ifBlank { "Your dork" }
        val dialog = AlertDialog.Builder(this)
            .setTitle("$name unlocked ${unlock.what}!")
            .setMessage("${unlock.days} days together")
            .setNegativeButton("Later", null)
            .setPositiveButton("Try it on") { _, _ -> browser.openPage("dork.html?wear=${unlock.part}.${unlock.value}") }
        app.dork.avatar(dp(48))?.let { dialog.setIcon(BitmapDrawable(resources, it)) }
        dialog.show()
        Log.d("Derp", "Your dork unlocked ${unlock.value}")
    }

    private fun peek() {
        val face = app.dork.avatar(dp(192)) ?: return
        val size = dp(96)
        val height = dp(150)
        // The stage's bottom edge hides your dork until it peeks up over it.
        val stage = FrameLayout(this)
        val group = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
        }
        group.addView(TextView(this).apply {
            text = "Peekaboo!"
            textSize = 14f
            typeface = MEDIUM
            setTextColor(if (palette.dark) Color.parseColor("#0F1115") else Color.WHITE)
            background = rounded(palette.accent, dpf(10))
            setPadding(dp(10), dp(3), dp(10), dp(3))
        })
        val dork = ImageView(this).apply {
            setImageBitmap(face)
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) = outline.setOval(0, 0, view.width, view.height)
            }
            clipToOutline = true
            pivotX = size / 2f
            pivotY = size.toFloat()
        }
        group.addView(dork, LinearLayout.LayoutParams(size, size).apply { topMargin = dp(6) })
        stage.addView(group, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
        ))
        val above = bottomInset + if (tablet) 0 else bar.height + progress.height
        root.addView(stage, FrameLayout.LayoutParams(dp(150), height, Gravity.BOTTOM or Gravity.START).apply {
            bottomMargin = above
            marginStart = dp(12)
        })
        group.translationY = height.toFloat()
        group.animate().translationY(height * 0.3f).setDuration(500).setInterpolator(OvershootInterpolator(1.4f)).withEndAction {
            ObjectAnimator.ofFloat(dork, View.ROTATION, 0f, -12f, 10f, -12f, 10f, 0f).setDuration(1000).start()
            group.animate().translationY(height.toFloat()).setStartDelay(1400).setDuration(380)
                .setInterpolator(AccelerateInterpolator())
                .withEndAction { root.removeView(stage) }
                .start()
        }.start()
        Log.d("Derp", "Peekaboo!")
    }

    /** Party mode: confetti from the menu button when you bookmark a page. */
    private fun confetti() {
        if (!Gag.PARTY.on(this) || !ValueAnimator.areAnimatorsEnabled()) return
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val at = IntArray(2).also { menuButton.getLocationInWindow(it) }
        val x = (at[0] - rootAt[0] + menuButton.width / 2).toFloat()
        val y = (at[1] - rootAt[1] + menuButton.height / 2).toFloat()
        root.addView(Burst(this, x, y, Burst.CONFETTI), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        Log.d("Derp", "Confetti!")
    }

    // Power typing: a few sparks from the caret as you type (at most every 40ms).
    private var sparkedAt = 0L
    private var sparksLogged = false

    private fun sparks() {
        val now = SystemClock.uptimeMillis()
        if (duckBusy || now - sparkedAt < 40 || !Gag.POWER.on(this) || !ValueAnimator.areAnimatorsEnabled()) return
        val layout = url.layout ?: return
        sparkedAt = now
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val at = IntArray(2).also { url.getLocationInWindow(it) }
        val caret = layout.getPrimaryHorizontal(url.selectionEnd.coerceIn(0, url.length()))
        val x = at[0] - rootAt[0] + url.compoundPaddingLeft - url.scrollX + caret
        val y = (at[1] - rootAt[1] + url.height / 2).toFloat()
        root.addView(Burst(this, x, y, Burst.SPARKS), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (!sparksLogged) {
            sparksLogged = true
            Log.d("Derp", "Sparks!")
        }
    }

    /** Hiccups: now and then (1 in 12) a page that's done loading gets the hiccups. */
    private fun maybeHiccup() {
        val tab = browser.current ?: return
        if (Gag.HICCUPS.on(this) && ValueAnimator.areAnimatorsEnabled() && browser.isWebPage(tab) && !fullScreen && Random.nextInt(12) == 0) {
            hiccup()
        }
    }

    private fun hiccup() {
        val hop = dpf(14)
        ObjectAnimator.ofFloat(geckoView, View.TRANSLATION_Y, 0f, -hop, 0f, -hop * 0.45f, 0f).setDuration(650).start()
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val at = IntArray(2).also { geckoView.getLocationInWindow(it) }
        val hic = TextView(this).apply {
            text = "hic!"
            textSize = 15f
            typeface = MEDIUM
            setTextColor(Color.parseColor("#3A2A00"))
            background = rounded(Color.parseColor("#FFD43B"), dpf(12))
            setPadding(dp(10), dp(3), dp(10), dp(3))
            alpha = 0f
            elevation = dpf(4)
        }
        root.addView(hic, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        hic.translationX = (at[0] - rootAt[0] + dp(16)).toFloat()
        hic.translationY = (at[1] - rootAt[1] + dp(14)).toFloat()
        hic.animate().alpha(1f).setDuration(150).withEndAction {
            hic.animate().translationYBy(-dpf(18)).alpha(0f).setStartDelay(700).setDuration(450)
                .withEndAction { root.removeView(hic) }
                .start()
        }.start()
        Log.d("Derp", "Hic!")
    }

    /** Tab ghosts: a closed tab floats up from its close button as a little ghost. */
    private fun ghostFrom(from: View) {
        if (!Gag.GHOSTS.on(this) || !ValueAnimator.areAnimatorsEnabled() || !from.isAttachedToWindow) return
        val size = dp(36)
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val at = IntArray(2).also { from.getLocationInWindow(it) }
        val ghost = ImageView(this).apply {
            setImageResource(R.drawable.ic_ghost)
            alpha = 0f
            scaleX = 0.5f
            scaleY = 0.5f
            elevation = dpf(6)
        }
        root.addView(ghost, FrameLayout.LayoutParams(size, size))
        ghost.translationX = (at[0] - rootAt[0] + from.width / 2 - size / 2).toFloat()
        ghost.translationY = (at[1] - rootAt[1] + from.height / 2 - size / 2).toFloat()
        ghost.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(180).withEndAction {
            ObjectAnimator.ofFloat(ghost, View.ROTATION, 0f, -10f, 10f, -8f, 0f).setDuration(1300).start()
            ghost.animate().translationYBy(-dpf(90)).alpha(0f).setDuration(1300)
                .withEndAction { root.removeView(ghost) }
                .start()
        }.start()
        Log.d("Derp", "Boo!")
    }

    // ── Menu ───────────────────────────────────────────────────────────────

    private fun showMenu() {
        val tab = browser.current ?: return
        hideKeyboard()
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(6), dp(6), dp(6), dp(6))
        }
        // Scrolls when it's taller than the room on screen (a small phone, landscape).
        val scroller = ScrollView(this).apply {
            isVerticalScrollBarEnabled = false
            addView(panel)
        }
        val popup = PopupWindow(scroller, dp(264), ViewGroup.LayoutParams.WRAP_CONTENT, true).apply {
            setBackgroundDrawable(rounded(palette.box, dpf(14), hairline, palette.line))
            elevation = dpf(8)
        }
        fun run(action: () -> Unit) {
            popup.dismiss()
            action()
        }

        // Quick actions as round buttons (on tablets, forward and reload are in the toolbar).
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val loading = tab.progress < 100
        fun quick(icon: Int, label: String, enabled: Boolean = true, action: () -> Unit) =
            row.addView(iconButton(icon, label) { run(action) }.apply { enable(this, enabled) }, LinearLayout.LayoutParams(0, dp(44), 1f))
        if (!tablet) {
            quick(R.drawable.ic_forward, "Forward", tab.canGoForward) { tab.session.goForward() }
            quick(if (loading) R.drawable.ic_stop else R.drawable.ic_reload, if (loading) "Stop" else "Reload") {
                if (loading) tab.session.stop() else tab.session.reload()
            }
        }
        val marked = browser.isWebPage(tab) && app.library.isBookmarked(tab.url)
        quick(if (marked) R.drawable.ic_star_filled else R.drawable.ic_star, if (marked) "Remove bookmark" else "Bookmark this page", browser.isWebPage(tab)) {
            val now = browser.toggleBookmark(tab)
            Toast.makeText(this, if (now) "Bookmarked" else "Bookmark removed", Toast.LENGTH_SHORT).show()
            if (now) confetti()
        }
        if (marked) (row.getChildAt(row.childCount - 1) as ImageButton).imageTintList = ColorStateList.valueOf(palette.accent)
        quick(R.drawable.ic_share, "Share", !browser.isDerpPage(tab)) { share(tab.url, tab.title) }
        quick(R.drawable.ic_plus, "New tab") { browser.newTab(null) }
        panel.addView(row)

        fun divider() = panel.addView(View(this).apply { setBackgroundColor(palette.line) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, hairline).apply {
                setMargins(dp(8), dp(5), dp(8), dp(5))
            })
        fun item(label: String, detail: String? = null, enabled: Boolean = true, action: () -> Unit) {
            val line = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                contentDescription = label
                setPadding(dp(14), 0, dp(14), 0)
                background = rowRipple(palette.press, dpf(8))
                isClickable = enabled
                isEnabled = enabled
                if (enabled) setOnClickListener { run(action) } else alpha = 0.38f
            }
            line.addView(TextView(this).apply {
                text = label
                textSize = 15f
                setTextColor(palette.text)
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (detail != null) {
                line.addView(TextView(this).apply {
                    text = detail
                    textSize = 14f
                    setTextColor(palette.dim)
                })
            }
            panel.addView(line, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)))
        }
        divider()
        item("New private tab") { browser.newTab(null, private = true) }
        item("Find in page", enabled = browser.isWebPage(tab) || browser.isReader(tab)) { openFind() }
        item("Reader view", enabled = browser.canRead(tab)) { browser.openReader(tab) }
        item("Add to home screen", enabled = browser.isWebPage(tab)) { addToHome(tab) }
        item("Screenshot with stickers", enabled = browser.isWebPage(tab)) { screenshotStickers(tab) }
        item("Calm this page", enabled = browser.isWebPage(tab)) { calm(tab) }
        item("Rebuild this page", enabled = browser.isWebPage(tab)) { rebuild(tab) }
        item("Desktop site", if (tab.desktop) "On" else "Off") { browser.toggleDesktop(tab) }
        item("Your dork") { browser.openDork() }
        divider()
        item("Bookmarks") { browser.openPage("bookmarks.html") }
        item("History") { browser.openPage("history.html") }
        item("Passwords") { browser.openPage("passwords.html") }
        item("2FA codes") { browser.openPage("passwords.html" + codesFor(tab) + "#codes") }
        item("Import data") { browser.openPage("import.html") }
        item("Your devices", if (app.pairing.paired) "Paired" else null) { browser.openPage("devices.html") }
        divider()
        item("Search engine", browser.engineLabel) { pickEngine() }
        item("AI answers in Doodle", if (browser.doodleAi) "Shown" else "Hidden") { doodleAi() }
        item("Look", Look.of(this).label) { pickLook() }
        item("Ad blocker", blockerState()) { adBlocker() }
        item("Page memory", if (app.memory.enabled) "On" else "Off") { pageMemory() }
        item("Memory Saver", if (browser.memorySaver) "On" else "Off") { memorySaver() }
        item("Just for fun", Gag.values().count { it.on(this) }.let { if (it == 0) "Off" else "$it on" }) { justForFun() }
        item("Clear browsing data") { confirmClear() }
        divider()
        item("Check for updates") { Updater.check(this, manual = true) }
        item("About Derp") { about() }

        panel.measure(
            View.MeasureSpec.makeMeasureSpec(dp(264), View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED),
        )
        val room = if (tablet) {
            val at = IntArray(2).also { menuButton.getLocationInWindow(it) }
            root.height - at[1] - menuButton.height - bottomInset - dp(12)
        } else {
            root.height - bar.height - bottomInset - topInset - dp(20)
        }
        if (panel.measuredHeight > room) popup.height = room
        if (tablet) {
            popup.showAsDropDown(menuButton, 0, dp(4), Gravity.END)
        } else {
            popup.showAtLocation(root, Gravity.BOTTOM or Gravity.END, dp(8), bar.height + bottomInset + dp(6))
        }
    }

    // ── Find in page ───────────────────────────────────────────────────────

    private val finding get() = findBar?.visibility == View.VISIBLE

    private fun openFind() {
        val field = findField ?: return
        browser.current?.session?.finder?.displayFlags =
            GeckoSession.FINDER_DISPLAY_HIGHLIGHT_ALL or GeckoSession.FINDER_DISPLAY_DRAW_LINK_OUTLINE
        bar.visibility = View.GONE
        findBar?.visibility = View.VISIBLE
        findCount?.text = ""
        field.setText("")
        field.requestFocus()
        getSystemService(InputMethodManager::class.java)?.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT)
    }

    private fun closeFind() {
        if (!finding) return
        browser.current?.session?.finder?.clear()
        findBar?.visibility = View.GONE
        bar.visibility = View.VISIBLE
        hideKeyboard()
    }

    private fun findText(text: String) {
        val finder = browser.current?.session?.finder ?: return
        if (text.isEmpty()) {
            finder.clear()
            findCount?.text = ""
            return
        }
        showFound(finder.find(text, 0))
    }

    private fun findAgain(backwards: Boolean) {
        val finder = browser.current?.session?.finder ?: return
        if (findField?.text.isNullOrEmpty()) return
        showFound(finder.find(null, if (backwards) GeckoSession.FINDER_FIND_BACKWARDS else 0))
    }

    private fun showFound(result: GeckoResult<GeckoSession.FinderResult>) {
        result.accept({ found ->
            if (found == null || !finding) return@accept
            findCount?.text = if (found.found) "${found.current}/${found.total}" else "0/0"
            findCount?.contentDescription = if (found.found) "Match ${found.current} of ${found.total}" else "No matches"
            Log.i("Derp", "Find in page: ${found.current} of ${found.total}")
        }, { error -> Log.w("Derp", "Find in page failed", error) })
    }

    // ── Add to home screen ─────────────────────────────────────────────────

    /** Pins the page to the home screen, with the site's own icon when it has
     * one (else its first letter); it opens in Derp. */
    private fun addToHome(tab: Tab) {
        val shortcuts = getSystemService(ShortcutManager::class.java)
        if (shortcuts == null || !shortcuts.isRequestPinShortcutSupported) {
            Toast.makeText(this, "Your home screen doesn't take shortcuts", Toast.LENGTH_SHORT).show()
            return
        }
        val address = tab.url
        val name = tab.title.ifBlank { browser.display(tab) }.ifBlank { address }
        val iconUrl = tab.icon?.takeIf { tab.pageUrl == address }
        Thread {
            val picture = iconUrl?.let { runCatching { fetchIcon(it) }.getOrNull() }
            val icon = homeIcon(picture, name, address)
            runOnUiThread {
                val open = Intent(Intent.ACTION_VIEW, Uri.parse(address), this, MainActivity::class.java)
                val info = ShortcutInfo.Builder(this, "site:" + address.hashCode())
                    .setShortLabel(name.take(25))
                    .setLongLabel(name.take(80))
                    .setIcon(Icon.createWithAdaptiveBitmap(icon))
                    .setIntent(open)
                    .build()
                shortcuts.requestPinShortcut(info, null)
                Log.i("Derp", "Add to home screen: asked to pin ${Uri.parse(address).host} (${if (picture != null) "site icon" else "letter"})")
            }
        }.start()
    }

    /** A site's icon (PNG, JPEG, WebP, ICO or SVG), up to half a megabyte. */
    private fun fetchIcon(address: String): Bitmap? {
        val connection = URL(address).openConnection() as HttpURLConnection
        connection.connectTimeout = 5000
        connection.readTimeout = 5000
        try {
            if (connection.responseCode != 200) return null
            val bytes = connection.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (out.size() < 512 * 1024) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    out.write(buffer, 0, read)
                }
                out.toByteArray()
            }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.let { return it }
            val text = bytes.toString(Charsets.UTF_8)
            if (!text.contains("<svg")) return null
            val svg = SVG.getFromString(text)
            val bitmap = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
            svg.setDocumentWidth(256f)
            svg.setDocumentHeight(256f)
            svg.renderToCanvas(Canvas(bitmap))
            return bitmap
        } finally {
            connection.disconnect()
        }
    }

    /** An adaptive home screen icon: the site's icon on white, or its first
     * letter on a color picked from its address (like the new tab page's tiles). */
    private fun homeIcon(picture: Bitmap?, name: String, address: String): Bitmap {
        val size = 432
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        if (picture != null && picture.width >= 16) {
            canvas.drawColor(Color.WHITE)
            val box = 224f
            val scale = box / maxOf(picture.width, picture.height)
            val w = picture.width * scale
            val h = picture.height * scale
            canvas.drawBitmap(picture, null, RectF((size - w) / 2, (size - h) / 2, (size + w) / 2, (size + h) / 2), paint)
        } else {
            val host = Uri.parse(address).host.orEmpty().removePrefix("www.")
            var hash = 0
            for (ch in host) hash = hash * 31 + ch.code
            canvas.drawColor(Color.HSVToColor(floatArrayOf((Math.abs(hash) % 360).toFloat(), 0.55f, 0.78f)))
            val letter = (name.trim().firstOrNull() ?: host.firstOrNull() ?: '?').uppercase()
            paint.color = Color.WHITE
            paint.textSize = 180f
            paint.typeface = MEDIUM
            paint.textAlign = Paint.Align.CENTER
            canvas.drawText(letter, size / 2f, size / 2f - (paint.descent() + paint.ascent()) / 2, paint)
        }
        return bitmap
    }

    // ── Ad blocker and Memory Saver ────────────────────────────────────────

    private fun blockerState() = when {
        app.blocker.extension == null -> "…"
        app.blocker.on -> "On"
        else -> "Off"
    }

    private fun adBlocker() {
        val blocker = app.blocker
        if (blocker.extension == null) {
            Toast.makeText(this, "The ad blocker is on its way. It needs an internet connection the first time.", Toast.LENGTH_LONG).show()
            blocker.start()
            return
        }
        val on = blocker.on
        AlertDialog.Builder(this)
            .setTitle("Ad blocker")
            .setMessage(
                if (on) "uBlock Origin is blocking ads and trackers on every site, private tabs too."
                else "uBlock Origin is off, so ads and trackers aren't blocked.",
            )
            .setPositiveButton(if (on) "Turn off" else "Turn on") { _, _ ->
                blocker.set(!on) { Toast.makeText(this, if (on) "Ad blocker off" else "Ad blocker on", Toast.LENGTH_SHORT).show() }
            }
            .setNeutralButton("Settings") { _, _ -> blocker.settingsUrl?.let { browser.newTab(it) } }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    /** Calm this page (calm.js): nothing moves, plays or follows you; again, and it's as it was. */
    private fun calm(tab: Tab) {
        val page = tab.page ?: return Toast.makeText(this, "This page can't be calmed yet; try again once it's loaded", Toast.LENGTH_SHORT).show()
        page.postMessage(JSONObject().put("type", "calm"))
    }

    /** Rebuild this page: a swarm of cursors rebuilds it (Swarm Rebuild, from CursorCraft); again, and it stops. */
    private fun rebuild(tab: Tab) {
        val page = tab.page ?: return Toast.makeText(this, "This page can't be rebuilt yet; try again once it's loaded", Toast.LENGTH_SHORT).show()
        page.postMessage(JSONObject().put("type", "swarm"))
    }

    /** Google's AI Overview and DuckDuckGo's AI answers in Doodle's results: hidden until you ask. */
    private fun doodleAi() {
        val on = !browser.doodleAi
        browser.doodleAi = on
        Toast.makeText(
            this,
            if (on) "Doodle shows AI answers: Google's AI Overview, DuckDuckGo's Search Assist" else "No AI answers in Doodle",
            Toast.LENGTH_LONG,
        ).show()
    }

    /** Page memory: what's new since you last looked, and picking up where you left off. */
    private fun pageMemory() {
        val on = !app.memory.enabled
        app.memory.enabled = on
        Toast.makeText(
            this,
            if (on) "Page memory on: Derp shows what's new since you last looked, and offers to pick up where you left off" else "Page memory off",
            Toast.LENGTH_LONG,
        ).show()
    }

    private fun memorySaver() {
        val on = !browser.memorySaver
        browser.memorySaver = on
        Toast.makeText(
            this,
            if (on) "Memory Saver on: tabs you haven't looked at for half an hour fall asleep" else "Memory Saver off",
            Toast.LENGTH_LONG,
        ).show()
    }

    // ── Your devices ───────────────────────────────────────────────────────

    /** A pairing code's link: pair with the computer that showed it, once you say so. */
    fun confirmPair(link: String) {
        if (Pairing.parse(link) == null) {
            Toast.makeText(this, "That pairing code didn't work. Make a new one on your computer.", Toast.LENGTH_LONG).show()
            return
        }
        val already = if (app.pairing.paired) "\n\nDerp on this phone is paired already; it'll leave that pair for this one." else ""
        // A code made for someone else's relay says so: everything you sync would go there.
        val relay = Pairing.parse(link)?.second
        val elsewhere = if (relay == null || relay == Pairing.RELAY) "" else
            "\n\nThis code syncs through ${Uri.parse(relay).host ?: relay}, not Derp's relay. Only pair if your computer showed it."
        AlertDialog.Builder(this)
            .setTitle("Pair with your computer?")
            .setMessage(
                "Your bookmarks, passwords and open tabs will be shared between Derp here and on your computer, " +
                    "end-to-end encrypted. Derp's relay passes them along without being able to read them.$elsewhere$already",
            )
            .setPositiveButton("Pair") { _, _ ->
                app.pairing.join(link) { message ->
                    Toast.makeText(this, message, Toast.LENGTH_LONG).show()
                    browser.openPage("devices.html")
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    /** Looks: Derp's colors (the same as desktop Derp's). */
    private fun pickLook() {
        val looks = Look.values()
        AlertDialog.Builder(this)
            .setTitle("Look")
            .setSingleChoiceItems(looks.map { it.label }.toTypedArray(), looks.indexOf(Look.of(this))) { d, which ->
                Look.set(this, looks[which])
                render()
                d.dismiss()
            }
            .show()
    }

    /** The search engine: Doodle with Google's or DuckDuckGo's results, or another. */
    private fun pickEngine() {
        val choices = DoodleResults.values().map { Engine.DOODLE to it } + Engine.values().filter { it != Engine.DOODLE }.map { it to null }
        val labels = choices.map { (engine, results) -> if (results != null) "Doodle, with ${results.label}’s results" else engine.label }
        val current = choices.indexOfFirst { (engine, results) -> engine == browser.engine && (results == null || results == browser.doodle) }
        AlertDialog.Builder(this)
            .setTitle("Search engine")
            .setSingleChoiceItems(labels.toTypedArray(), current) { d, which ->
                val (engine, results) = choices[which]
                browser.engine = engine
                results?.let { browser.doodle = it }
                d.dismiss()
            }
            .show()
    }

    private fun confirmClear() {
        AlertDialog.Builder(this)
            .setTitle("Clear browsing data?")
            .setMessage("This deletes your history, cookies, site data and the cache, so you'll be signed out of websites. Your tabs, bookmarks, passwords and your dork stay.")
            .setPositiveButton("Clear") { _, _ ->
                app.runtime.storageController.clearData(StorageController.ClearFlags.ALL)
                app.library.clearHistory()
                app.pairing.historyCleared()
                app.memory.clear()
                Toast.makeText(this, "Browsing data cleared", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun about() {
        val engine = listOf("MOZILLA_VERSION", "MOZ_APP_VERSION").firstNotNullOfOrNull { field ->
            runCatching { Class.forName("org.mozilla.geckoview.BuildConfig").getField(field).get(null) as String }.getOrNull()
        }
        AlertDialog.Builder(this)
            .setTitle("Derp ${BuildConfig.VERSION_NAME}")
            .setMessage(
                "A fast, fluid browser with a goofy streak.\n\n" +
                    "Engine: GeckoView ${engine ?: ""}, Mozilla's Firefox engine for apps.\n" +
                    "Tracking protection: strict, with tracking parameters stripped from links. No telemetry.\n\n" +
                    "Derp is open source and isn't affiliated with Mozilla.",
            )
            .setPositiveButton("Website") { _, _ -> browser.newTab("https://kingbennet800.github.io/derp/") }
            .setNeutralButton("What’s new") { _, _ -> showWhatsNew(WhatsNew.current(this)) }
            .setNegativeButton("Close", null)
            .show()
    }

    /** What's new: the new things in [releases] (newest first), each with
     * where to find it, under your dork. */
    private fun showWhatsNew(releases: List<WhatsNew.Release>) {
        if (releases.isEmpty() || isFinishing) return
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(4), dp(24), dp(4))
        }
        for (release in releases) {
            if (releases.size > 1) {
                list.addView(TextView(this).apply {
                    text = "Derp ${release.version}: ${release.title}"
                    textSize = 13f
                    typeface = MEDIUM
                    setTextColor(palette.accent)
                    setPadding(0, dp(10), 0, dp(2))
                })
            }
            for (item in release.items) {
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    setPadding(0, dp(8), 0, dp(8))
                }
                row.addView(TextView(this).apply {
                    text = item.icon
                    textSize = 22f
                    gravity = Gravity.CENTER
                }, LinearLayout.LayoutParams(dp(40), dp(40)).apply { marginEnd = dp(12) })
                val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                words.addView(TextView(this).apply {
                    text = item.title
                    textSize = 16f
                    typeface = MEDIUM
                })
                words.addView(TextView(this).apply {
                    text = item.text
                    textSize = 14f
                })
                item.where?.let { where ->
                    words.addView(TextView(this).apply {
                        text = where
                        textSize = 13f
                        alpha = 0.6f
                        setPadding(0, dp(2), 0, 0)
                    })
                }
                row.addView(words, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                list.addView(row)
            }
        }
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(24), dp(20), dp(24), dp(8))
        }
        app.dork.avatar(dp(56))?.let { face ->
            head.addView(ImageView(this).apply { setImageBitmap(face) }, LinearLayout.LayoutParams(dp(56), dp(56)).apply { marginEnd = dp(14) })
        }
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        titles.addView(TextView(this).apply {
            text = "What’s new in Derp ${releases.first().version}"
            textSize = 20f
            typeface = MEDIUM
        })
        titles.addView(TextView(this).apply {
            text = releases.first().title
            textSize = 14f
            alpha = 0.7f
        })
        head.addView(titles)
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(head)
            addView(ScrollView(this@MainActivity).apply { addView(list) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        }
        AlertDialog.Builder(this)
            .setView(panel)
            .setPositiveButton("Nice!", null)
            .show()
        Log.d("Derp", "What's new: ${releases.joinToString { it.version }}")
    }

    private var updateOffer: AlertDialog? = null

    fun offerUpdate(version: String, later: () -> Unit, install: () -> Unit) {
        if (updateOffer?.isShowing == true) return
        updateOffer = AlertDialog.Builder(this)
            .setTitle("Derp $version is out")
            .setMessage("Update now? Your tabs, bookmarks, passwords and your dork stay.")
            .setPositiveButton("Update") { _, _ -> install() }
            .setNegativeButton("Later") { _, _ -> later() }
            .show()
    }

    /** The package installer's answer about an update. It comes by a name only
     * Derp can use (InstallStatus in the manifest, not exported): any app can
     * open Derp, but none can pass itself off as the installer. */
    private fun isInstallStatus(intent: Intent?) = intent?.component?.className == Updater.STATUS

    private fun installStatus(intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                confirm?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> Toast.makeText(this, "The update wasn't installed", Toast.LENGTH_SHORT).show()
        }
    }

    // ── Tabs view ──────────────────────────────────────────────────────────

    private fun openTabs() {
        hideKeyboard()
        url.clearFocus()
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Palette.of(this@MainActivity, false).frame)
            isClickable = true
            alpha = 0f
            translationY = dpf(24)
        }
        tabsPanel = panel
        root.addView(panel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        fillTabs(panel)
        root.requestApplyInsets()
        panel.animate().alpha(1f).translationY(0f).setDuration(180).start()
    }

    private fun closeTabs() {
        val panel = tabsPanel ?: return
        tabsPanel = null
        panel.animate().alpha(0f).translationY(dpf(24)).setDuration(140).withEndAction { root.removeView(panel) }.start()
    }

    private fun fillTabs(panel: LinearLayout) {
        val base = Palette.of(this, false)
        panel.removeAllViews()
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(22), dp(14), dp(10), dp(8))
        }
        header.addView(TextView(this).apply {
            text = "Tabs"
            textSize = 22f
            typeface = MEDIUM
            setTextColor(base.text)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        header.addView(iconButton(R.drawable.ic_mask, "New private tab", base) {
            closeTabs()
            browser.newTab(null, private = true)
        }, LinearLayout.LayoutParams(dp(44), dp(44)))
        header.addView(iconButton(R.drawable.ic_plus, "Open a new tab", base) {
            closeTabs()
            browser.newTab(null)
        }, LinearLayout.LayoutParams(dp(44), dp(44)))
        panel.addView(header)

        // Like desktop's tabs: the one in front is a card the toolbar's color, the rest sit flat.
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(2), dp(10), dp(20))
        }
        for (tab in browser.tabs) {
            val selected = tab === browser.current
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = if (selected) rounded(base.toolbar, dpf(12), hairline, base.line) else null
                foreground = rowRipple(base.press, dpf(12))
                setPadding(dp(14), dp(10), dp(4), dp(10))
                setOnClickListener {
                    browser.select(tab)
                    closeTabs()
                }
                if (tab.asleep) alpha = ASLEEP
            }
            card.addView(ImageView(this).apply { tabIcon(this, tab, base) }, LinearLayout.LayoutParams(dp(18), dp(18)))
            val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            words.addView(TextView(this).apply {
                text = tabTitle(tab)
                textSize = 15f
                if (selected) typeface = MEDIUM
                setTextColor(base.text)
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
            })
            words.addView(TextView(this).apply {
                text = listOfNotNull(if (tab.private) "Private" else null, browser.display(tab).ifBlank { null }).joinToString(" · ").ifBlank { "Derp" }
                textSize = 13f
                setTextColor(base.dim)
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
            })
            card.addView(words, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(14) })
            lateinit var close: ImageButton
            close = iconButton(R.drawable.ic_close, "Close tab", base) {
                ghostFrom(close)
                browser.close(tab)
            }
            card.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))
            list.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(4)
            })
        }
        panel.addView(ScrollView(this).apply { addView(list) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    }

    // ── Pages asking for things ────────────────────────────────────────────

    fun onFullScreen(on: Boolean) {
        if (on) closeFind()
        fullScreen = on
        bar.visibility = if (on) View.GONE else View.VISIBLE
        progress.visibility = if (on) View.GONE else View.VISIBLE
        strip?.visibility = if (on) View.GONE else View.VISIBLE
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let {
                if (on) {
                    it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    it.hide(WindowInsets.Type.systemBars())
                } else {
                    it.show(WindowInsets.Type.systemBars())
                }
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (on) {
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            } else {
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            }
            systemBarIcons(palette.dark)
        }
        root.requestApplyInsets()
    }

    /** Long-press on a link or image. */
    fun contextMenu(tab: Tab, element: GeckoSession.ContentDelegate.ContextElement) {
        val link = element.linkUri
        val image = element.srcUri?.takeIf { element.type == GeckoSession.ContentDelegate.ContextElement.TYPE_IMAGE }
        val actions = mutableListOf<Pair<String, () -> Unit>>()
        fun add(label: String, action: () -> Unit) {
            actions += label to action
        }
        if (link != null) {
            add("Open in new tab") {
                browser.newTab(link, private = tab.private, select = false, parent = tab)
                Toast.makeText(this, "Opened in a new tab", Toast.LENGTH_SHORT).show()
            }
            if (!tab.private) add("Open in private tab") { browser.newTab(link, private = true, parent = tab) }
            add("Copy link") { copy(link) }
            add("Share link") { share(link, element.title) }
        }
        if (image != null) {
            add("Open image in new tab") { browser.newTab(image, private = tab.private, parent = tab) }
            add("Copy image address") { copy(image) }
        }
        if (actions.isEmpty()) return
        AlertDialog.Builder(this)
            .setTitle(link ?: image)
            .setItems(actions.map { it.first }.toTypedArray()) { _, which -> actions[which].second() }
            .show()
    }

    fun download(response: WebResponse) {
        carryDownload()
        Downloads.save(this, response) { name ->
            // (Android 8 and 9 keep it in Derp's own files: Android › data › Derp's folder › files › Download.)
            val where = if (Build.VERSION.SDK_INT >= 29) "to Downloads" else "in Derp's Download folder"
            Toast.makeText(this, if (name != null) "Saved $name $where" else "The download didn't finish", Toast.LENGTH_SHORT).show()
        }
    }

    /** Download duck: a duck carries the download along the toolbar, drops it
     * off at the end, and goes. */
    private fun carryDownload() {
        if (!Gag.DOWNLOAD_DUCK.on(this) || !ValueAnimator.areAnimatorsEnabled() || fullScreen) return
        val size = dp(30)
        val duck = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.BOTTOM
        }
        // The duck walks left; this one walks right, its parcel in its beak.
        val bird = ImageView(this).apply {
            setImageResource(R.drawable.ic_duck)
            scaleX = -1f
        }
        val parcel = ImageView(this).apply {
            setImageResource(R.drawable.ic_parcel)
            translationY = -dpf(11)
        }
        duck.addView(bird, LinearLayout.LayoutParams(size, size))
        duck.addView(parcel, LinearLayout.LayoutParams(dp(18), dp(18)).apply { marginStart = -dp(6) })
        // On the toolbar's edge by the page: its top on phones, its bottom on tablets.
        val rootAt = IntArray(2).also { root.getLocationInWindow(it) }
        val barAt = IntArray(2).also { bar.getLocationInWindow(it) }
        val top = barAt[1] - rootAt[1]
        root.addView(duck, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        duck.translationX = dpf(12)
        duck.translationY = (if (tablet) top + bar.height - size + dp(4) else top - size + dp(6)).toFloat()
        val waddle = ObjectAnimator.ofFloat(bird, View.ROTATION, -8f, 8f).setDuration(300).apply {
            repeatMode = ValueAnimator.REVERSE
            repeatCount = ValueAnimator.INFINITE
            start()
        }
        duck.animate().translationX(root.width - dpf(64)).setDuration(2200).setInterpolator(AccelerateDecelerateInterpolator()).withEndAction {
            parcel.animate().translationX(dpf(22)).scaleX(0.3f).scaleY(0.3f).alpha(0f).setDuration(380).start()
            duck.animate().alpha(0f).translationYBy(dpf(8)).setStartDelay(380).setDuration(600).withEndAction {
                waddle.cancel()
                root.removeView(duck)
            }.start()
        }.start()
        Log.d("Derp", "The download duck is on its way")
    }

    // ── Screenshot with stickers ───────────────────────────────────────────

    /** A picture of the page, into the sticker editor (stickers.html, desktop
     * Derp's editor) in a new tab. */
    private fun screenshotStickers(tab: Tab) {
        geckoView.capturePixels().accept({ bitmap ->
            val shot = bitmap ?: return@accept
            Thread {
                // At most 2000px along its long side, to keep it quick to pass along.
                val scale = minOf(1f, 2000f / maxOf(shot.width, shot.height))
                val picture = if (scale < 1f) Bitmap.createScaledBitmap(shot, (shot.width * scale).toInt(), (shot.height * scale).toInt(), true) else shot
                val png = ByteArrayOutputStream().also { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
                val url = "data:image/png;base64," + Base64.encodeToString(png, Base64.NO_WRAP)
                runOnUiThread { browser.openStickers(url, tab) }
            }.start()
        }, { error ->
            Log.e("Derp", "Screenshot didn't work", error)
            Toast.makeText(this, "The screenshot didn't work", Toast.LENGTH_SHORT).show()
        })
    }

    /** Saves the sticker editor's picture (a PNG data: URL) to Pictures/Derp. */
    fun saveStickers(png: String, done: (Boolean) -> Unit) {
        Thread {
            val saved = runCatching {
                val bytes = Base64.decode(png.substringAfter("base64,"), Base64.DEFAULT)
                val name = "Derp screenshot ${SimpleDateFormat("yyyy-MM-dd 'at' HH.mm.ss", Locale.US).format(Date())}.png"
                if (Build.VERSION.SDK_INT >= 29) {
                    val values = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, name)
                        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                        put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Derp")
                        put(MediaStore.Images.Media.IS_PENDING, 1)
                    }
                    val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: error("couldn't create the file")
                    contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
                    values.clear()
                    values.put(MediaStore.Images.Media.IS_PENDING, 0)
                    contentResolver.update(uri, values, null, null)
                } else {
                    val dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: filesDir
                    File(dir, name).writeBytes(bytes)
                }
                true
            }.getOrDefault(false)
            runOnUiThread {
                Toast.makeText(this, if (saved) "Saved to Pictures" else "The picture didn't save", Toast.LENGTH_SHORT).show()
                Log.d("Derp", "Stickers saved: $saved")
                done(saved)
            }
        }.start()
    }

    /** A pairing link tapped on a web page: pairing codes come from your computer. */
    fun pairFromComputer() = toast("To pair, scan the code your computer shows: ⋮ → Your devices → Scan the code")

    private var scanDone: (() -> Unit)? = null
    /** A 2FA code's QR code being scanned (rather than a pairing code): what to do with it. */
    private var codeScanned: ((String?) -> Unit)? = null

    /** ⋮ → 2FA codes: on a web page, the page offers to add one for its site. */
    private fun codesFor(tab: Tab): String {
        if (!browser.isWebPage(tab)) return ""
        val site = Codes.siteOf(tab.url) ?: return ""
        return "?site=" + Uri.encode(site)
    }

    /** 2FA codes → Scan the QR code: the camera reads the code a site shows to set up an authenticator. */
    fun scanCode(done: (String?) -> Unit) {
        codeScanned?.invoke(null)
        codeScanned = done
        IntentIntegrator(this)
            .setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
            .setPrompt("Point at the QR code the site shows for an authenticator app")
            .setBeepEnabled(false)
            .setOrientationLocked(false)
            .initiateScan()
    }

    /** Your devices → Scan the code: the camera reads your computer's pairing
     * code (ZXing's scanner), and Derp asks before it pairs. */
    fun scanPairingCode(done: () -> Unit) {
        scanDone?.invoke()
        scanDone = done
        IntentIntegrator(this)
            .setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
            .setPrompt("Point at the pairing code on your computer")
            .setBeepEnabled(false)
            .setOrientationLocked(false)
            .initiateScan()
    }

    fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    /** mailto:, tel:, intent: and other apps' links ([asking]: a page did it on
     * its own, so you say whether it may). */
    fun openExternal(uri: String, tab: Tab, asking: Boolean = false) {
        if (asking) {
            val site = runCatching { Uri.parse(tab.url).host?.removePrefix("www.") }.getOrNull() ?: "This page"
            AlertDialog.Builder(this)
                .setTitle("Open another app?")
                .setMessage("$site wants to open a link in another app.")
                .setPositiveButton("Open") { _, _ -> openExternal(uri, tab) }
                .setNegativeButton(android.R.string.cancel, null)
                .show()
            return
        }
        val intent = if (uri.startsWith("intent:")) {
            runCatching { Intent.parseUri(uri, Intent.URI_INTENT_SCHEME) }.getOrNull()
        } else {
            Intent(Intent.ACTION_VIEW, Uri.parse(uri))
        } ?: return
        intent.addCategory(Intent.CATEGORY_BROWSABLE)
        intent.component = null
        intent.selector = null
        // A link can't pass on access to anything of Derp's (its downloads, say).
        intent.flags = intent.flags and (
            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            ).inv()
        try {
            startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            val fallback = intent.getStringExtra("browser_fallback_url")
            if (fallback != null && (fallback.startsWith("https://") || fallback.startsWith("http://"))) {
                browser.load(tab, fallback)
            } else {
                Toast.makeText(this, "No app here can open that link", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun requestAndroidPermissions(permissions: List<String>, callback: GeckoSession.PermissionDelegate.Callback) {
        if (permissions.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }) return callback.grant()
        // One request at a time: a second page waiting forever would never hear back.
        if (permissionCallback != null) return callback.reject()
        permissionCallback = callback
        requestPermissions(permissions.toTypedArray(), REQUEST_PERMISSIONS)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_PERMISSIONS) return
        val callback = permissionCallback ?: return
        permissionCallback = null
        if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) callback.grant() else callback.reject()
    }

    fun pickFiles(intent: Intent, done: (Int, Intent?) -> Unit) {
        filesCallback = done
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent.createChooser(intent, null), REQUEST_FILES)
        } catch (e: ActivityNotFoundException) {
            filesCallback = null
            done(RESULT_CANCELED, null)
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == IntentIntegrator.REQUEST_CODE) {
            val code = IntentIntegrator.parseActivityResult(requestCode, resultCode, data)?.contents
            codeScanned?.let { done ->
                codeScanned = null
                done(code)
                return
            }
            when {
                code == null -> Unit // (you went back)
                code.startsWith(Pairing.LINK) -> confirmPair(code)
                else -> toast("That isn't a pairing code from Derp. On your computer: Settings → You and your dork → Pair a phone")
            }
            scanDone?.invoke()
            scanDone = null
            return
        }
        when (requestCode) {
            REQUEST_FILES -> {
                filesCallback?.invoke(resultCode, data)
                filesCallback = null
            }
            REQUEST_IMPORT -> {
                importDone?.invoke(resultCode, data)
                importDone = null
            }
            REQUEST_BACKUP -> {
                backupDone?.invoke(resultCode, data)
                backupDone = null
            }
            REQUEST_UNLOCK -> {
                val ok = resultCode == RESULT_OK
                if (ok) unlockedUntil = System.currentTimeMillis() + 2 * 60 * 1000
                unlockDone?.invoke(ok)
                unlockDone = null
            }
        }
    }

    // ── Import data and passwords ──────────────────────────────────────────

    private var importDone: ((Int, Intent?) -> Unit)? = null
    private var unlockDone: ((Boolean) -> Unit)? = null
    private var unlockedUntil = 0L

    /** Import data: pick a bookmarks (.html) or passwords (.csv) file another
     * browser exported, and add what's in it. */
    fun importFile(kind: String, done: (JSONObject) -> Unit) {
        val passwords = kind == "passwords"
        importDone = { code, data ->
            val uri = data?.data
            if (code != RESULT_OK || uri == null) {
                done(JSONObject().put("ok", true).put("cancelled", true))
            } else {
                Thread {
                    val reply = runCatching {
                        val bytes = contentResolver.openInputStream(uri)!!.use { it.readBytes() }
                        check(bytes.size < 50 * 1024 * 1024) { "That file is too big" }
                        val text = bytes.toString(Charsets.UTF_8)
                        if (passwords) {
                            val logins = Imports.logins(text)
                            val (added, updated) = app.logins.import(logins)
                            JSONObject().put("ok", true).put("found", logins.size).put("added", added).put("updated", updated)
                        } else {
                            val marks = Imports.bookmarks(text)
                            JSONObject().put("ok", true).put("found", marks.size).put("added", app.library.importBookmarks(marks))
                        }
                    }.getOrElse { JSONObject().put("ok", false).put("error", it.message ?: it.toString()) }
                    runOnUiThread { done(reply) }
                }.start()
            }
        }
        val types = if (passwords) {
            arrayOf("text/csv", "text/comma-separated-values", "text/plain", "application/csv", "application/vnd.ms-excel", "application/octet-stream")
        } else {
            arrayOf("text/html", "application/xhtml+xml", "text/plain", "application/octet-stream")
        }
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, types)
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(pick, REQUEST_IMPORT)
        } catch (e: ActivityNotFoundException) {
            importDone = null
            done(JSONObject().put("ok", false).put("error", "No app here can pick files"))
        }
    }

    /** Your screen lock, before showing or copying a saved password (good for
     * two minutes). Phones without a screen lock skip this. */
    fun unlock(done: (Boolean) -> Unit) {
        val keyguard = getSystemService(KeyguardManager::class.java)
        if (keyguard == null || !keyguard.isDeviceSecure || System.currentTimeMillis() < unlockedUntil) return done(true)
        @Suppress("DEPRECATION")
        val confirm = keyguard.createConfirmDeviceCredentialIntent("Your passwords", "Confirm it’s you to see your saved passwords")
            ?: return done(true)
        // Already asking (say, Show tapped twice): this one doesn't wait forever.
        if (unlockDone != null) return done(false)
        unlockDone = done
        @Suppress("DEPRECATION")
        startActivityForResult(confirm, REQUEST_UNLOCK)
    }

    /** Copies a password (or a 2FA code), marked sensitive so Android doesn't show it in previews. */
    fun copySecret(text: String, what: String = "Password") {
        val clip = ClipData.newPlainText(what, text)
        clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
        getSystemService(ClipboardManager::class.java)?.setPrimaryClip(clip)
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, "$what copied", Toast.LENGTH_SHORT).show()
    }

    // ── Back up and restore ────────────────────────────────────────────────

    private var backupDone: ((Int, Intent?) -> Unit)? = null

    /** Asks for a backup's passphrase ([twice] when choosing one); null if you cancel. */
    private fun askPassphrase(message: String, twice: Boolean, done: (String?) -> Unit) {
        val pad = (20 * resources.displayMetrics.density).toInt()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, 0)
        }
        fun field(hint: String) = EditText(this).apply {
            this.hint = hint
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            box.addView(this)
        }
        val first = field("Passphrase")
        val second = if (twice) field("The same again") else null
        var answered = false
        val dialog = AlertDialog.Builder(this)
            .setTitle("Derp backup")
            .setMessage(message)
            .setView(box)
            .setPositiveButton(android.R.string.ok, null)
            .setNegativeButton(android.R.string.cancel, null)
            .setOnDismissListener { if (!answered) done(null) }
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val text = first.text.toString()
                when {
                    twice && text.length < BackupFormat.MIN_PASSPHRASE ->
                        first.error = "At least ${BackupFormat.MIN_PASSPHRASE} characters (a few words is best)"
                    second != null && second.text.toString() != text -> second.error = "These don't match"
                    text.isEmpty() -> first.error = "Type the passphrase"
                    else -> {
                        answered = true
                        dialog.dismiss()
                        done(text)
                    }
                }
            }
        }
        dialog.show()
    }

    private fun backupSettings(): JSONObject = JSONObject()
        .put("doodle", browser.doodle.name.lowercase())
        .put("doodleAI", browser.doodleAi)
        .put("look", Look.of(this).name.lowercase())

    private fun restoreSettings(settings: JSONObject?) {
        settings ?: return
        DoodleResults.values().firstOrNull { it.name.lowercase() == settings.optString("doodle") }?.let { browser.doodle = it }
        if (settings.opt("doodleAI") is Boolean) browser.doodleAi = settings.getBoolean("doodleAI")
        Look.values().firstOrNull { it.name.lowercase() == settings.optString("look") }?.let {
            Look.set(this, it)
            render()
        }
    }

    /** Import data → Save a backup: a passphrase, then where to save the file. */
    fun saveBackup(done: (JSONObject) -> Unit) {
        askPassphrase("Choose a passphrase for this backup. You’ll need it to restore it: Derp can’t get it back for you.", twice = true) { passphrase ->
            passphrase ?: return@askPassphrase done(JSONObject().put("ok", true).put("cancelled", true))
            val settings = backupSettings()
            backupDone = { code, data ->
                val uri = data?.data
                if (code != RESULT_OK || uri == null) {
                    done(JSONObject().put("ok", true).put("cancelled", true))
                } else {
                    Thread {
                        val reply = runCatching {
                            val payload = app.backup.gather(settings)
                            contentResolver.openOutputStream(uri, "wt")!!.use { it.write(BackupFormat.seal(payload, passphrase).toByteArray(Charsets.UTF_8)) }
                            JSONObject().put("ok", true)
                                .put("bookmarks", payload.getJSONArray("bookmarks").length())
                                .put("logins", payload.getJSONArray("logins").length())
                                .put("codes", payload.getJSONArray("codes").length())
                        }.getOrElse { JSONObject().put("ok", false).put("error", it.message ?: it.toString()) }
                        runOnUiThread { done(reply) }
                    }.start()
                }
            }
            val name = "Derp backup ${SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())}.derpbackup"
            val create = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, name)
            try {
                @Suppress("DEPRECATION")
                startActivityForResult(create, REQUEST_BACKUP)
            } catch (e: ActivityNotFoundException) {
                backupDone = null
                done(JSONObject().put("ok", false).put("error", "No app here can save files"))
            }
        }
    }

    /** Import data → Restore a backup: the file, then its passphrase. */
    fun restoreBackup(done: (JSONObject) -> Unit) {
        backupDone = { code, data ->
            val uri = data?.data
            if (code != RESULT_OK || uri == null) {
                done(JSONObject().put("ok", true).put("cancelled", true))
            } else {
                val text = runCatching {
                    contentResolver.openInputStream(uri)!!.use { it.readBytes() }.also { check(it.size < 100 * 1024 * 1024) }.toString(Charsets.UTF_8)
                }.getOrNull()
                if (text == null) done(JSONObject().put("ok", false).put("error", "That file couldn’t be read")) else restoreFrom(text, "The passphrase for this backup:", done)
            }
        }
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(pick, REQUEST_BACKUP)
        } catch (e: ActivityNotFoundException) {
            backupDone = null
            done(JSONObject().put("ok", false).put("error", "No app here can pick files"))
        }
    }

    private fun restoreFrom(text: String, ask: String, done: (JSONObject) -> Unit) {
        askPassphrase(ask, twice = false) { passphrase ->
            passphrase ?: return@askPassphrase done(JSONObject().put("ok", true).put("cancelled", true))
            Thread {
                val result = runCatching {
                    val payload = BackupFormat.open(text, passphrase)
                    payload to app.backup.restore(payload)
                }
                runOnUiThread {
                    result.onSuccess { (payload, restored) ->
                        restoreSettings(payload.optJSONObject("settings"))
                        done(JSONObject().put("ok", true).put("restored", true)
                            .put("bookmarks", restored.bookmarks).put("logins", restored.logins).put("codes", restored.codes))
                    }.onFailure { e ->
                        when {
                            e is BackupFormat.Error && "passphrase" in (e.message ?: "") -> restoreFrom(text, "${e.message} Try again:", done)
                            else -> done(JSONObject().put("ok", false).put("error", e.message ?: e.toString()))
                        }
                    }
                }
            }.start()
        }
    }

    fun share(text: String, title: String? = null) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        if (!title.isNullOrBlank()) send.putExtra(Intent.EXTRA_SUBJECT, title)
        startActivity(Intent.createChooser(send, null))
    }

    private fun copy(text: String) {
        getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Link", text))
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, "Copied", Toast.LENGTH_SHORT).show()
    }

    companion object {
        private const val REQUEST_PERMISSIONS = 1
        private const val REQUEST_FILES = 2
        private const val REQUEST_IMPORT = 3
        private const val REQUEST_UNLOCK = 4
        private const val REQUEST_BACKUP = 5
        /** Memory Saver looks over your tabs this often. */
        private const val SWEEP = 5 * 60 * 1000L
        /** Away this long, your dork pet has napped. */
        private const val NAP = 5 * 60 * 1000L
        /** Sleeping tabs fade, like on desktop. */
        private const val ASLEEP = 0.55f
        /** Private tabs' mask on light backgrounds (their own accent is for dark ones). */
        private val VIOLET = Color.parseColor("#7C5CF5")
    }
}
