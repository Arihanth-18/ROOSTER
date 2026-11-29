package com.rooster.app.wake

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.interfaces.fabric.ReactSurface
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Floating ROOSTER: just the face, floating over the home screen and any app, with what is being
 * said shown underneath (React Native component "RoosterIsland", same voice logic as the app).
 * The window is exactly the size of the face + caption, so the rest of the screen stays touchable.
 *
 * Closing never depends on the JavaScript side (which Android may restart): press and hold the
 * face, or drag it onto the ✕ at the bottom — both handled here. A heartbeat watchdog removes the
 * window if the JavaScript side stops, so an empty window can never be left on screen.
 */
object IslandOverlay {
  private const val TAG = "RoosterIsland"
  private const val START_DP = 126
  private const val LONG_PRESS_MS = 800L
  /** No heartbeat from the island for this long → it's gone; remove the window. */
  private const val HEARTBEAT_TIMEOUT_MS = 12_000L
  private val main = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var surface: ReactSurface? = null
  private var params: WindowManager.LayoutParams? = null
  private var appCtx: Context? = null
  private var lastBeat = 0L
  /** Where ROOSTER is: centre x and top y of the window, in pixels. Kept when the caption changes size. */
  private var centerX = -1
  private var top = -1

  fun isShowing() = view != null

  /** Shows ROOSTER fresh (an island already on screen is rebuilt, so a stale one never lingers). */
  fun show(ctx: Context) {
    main.post {
      val app = ctx.applicationContext
      appCtx = app
      if (view != null) removeNow(app, resumeWake = false)
      if (!Settings.canDrawOverlays(app)) return@post
      try {
        val host = (app as ReactApplication).reactHost ?: return@post
        val s = host.createSurface(app, "RoosterIsland", Bundle())
        s.start()
        val content = s.view ?: return@post
        val d = app.resources.displayMetrics.density
        val size = (START_DP * d).toInt()
        if (centerX < 0) centerX = app.resources.displayMetrics.widthPixels / 2
        if (top < 0) top = statusBarHeight(app) + (8 * d).toInt()
        val lp = WindowManager.LayoutParams(
          size,
          size,
          WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
          WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
          PixelFormat.TRANSLUCENT,
        ).apply {
          gravity = Gravity.TOP or Gravity.START
          x = centerX - size / 2
          y = top
        }
        val frame = DragFrame(app).apply { addView(content) }
        app.getSystemService(WindowManager::class.java).addView(frame, lp)
        view = frame
        surface = s
        params = lp
        lastBeat = SystemClock.uptimeMillis()
        main.removeCallbacks(watchdog)
        main.postDelayed(watchdog, HEARTBEAT_TIMEOUT_MS)
        startKeepAlive(app, 0)
      } catch (e: Exception) {
        Log.e(TAG, "Could not show ROOSTER: ${e.message}")
        removeNow(app, resumeWake = true)
      }
    }
  }

  // ------------------------------------------------------------------ keep JavaScript running

  /**
   * React Native pauses JavaScript timers while ROOSTER's app is in the background — which is
   * exactly when the floating face is used (over the home screen or another app). A running
   * "headless task" keeps timers going, so the face can listen, speak and send its heartbeat.
   * The task (JS: "RoosterIslandKeepAlive", which never finishes on its own) ends when the face closes.
   */
  private var keepAliveTask: Int? = null

  private fun startKeepAlive(app: Context, attempt: Int) {
    if (view == null || keepAliveTask != null) return
    val rc = (app as? ReactApplication)?.reactHost?.currentReactContext
    if (rc == null) {
      // The JavaScript side may still be starting: try again shortly.
      if (attempt < 40) main.postDelayed({ startKeepAlive(app, attempt + 1) }, 150)
      return
    }
    try {
      keepAliveTask = HeadlessJsTaskContext.getInstance(rc)
        .startTask(HeadlessJsTaskConfig("RoosterIslandKeepAlive", Arguments.createMap(), 0, true))
    } catch (e: Exception) {
      Log.w(TAG, "Could not keep JavaScript running: ${e.message}")
    }
  }

  private fun stopKeepAlive(app: Context) {
    val id = keepAliveTask ?: return
    keepAliveTask = null
    try {
      val rc = (app as? ReactApplication)?.reactHost?.currentReactContext ?: return
      HeadlessJsTaskContext.getInstance(rc).finishTask(id)
    } catch (_: Exception) { }
  }

  /** The island is alive (called every few seconds from JavaScript). */
  fun heartbeat() {
    lastBeat = SystemClock.uptimeMillis()
  }

  private val watchdog = object : Runnable {
    override fun run() {
      val app = appCtx ?: return
      if (view == null) return
      if (SystemClock.uptimeMillis() - lastBeat > HEARTBEAT_TIMEOUT_MS) {
        Log.w(TAG, "No heartbeat from the island: removing its window")
        removeNow(app, resumeWake = true)
      } else {
        main.postDelayed(this, 3000)
      }
    }
  }

  /** The island measured its content (dp): fit the window to it, keeping ROOSTER where it is. */
  fun resize(ctx: Context, widthDp: Double, heightDp: Double) {
    main.post {
      heartbeat()
      val v = view ?: return@post
      val lp = params ?: return@post
      val dm = ctx.resources.displayMetrics
      val w = (widthDp * dm.density).toInt().coerceAtLeast(1)
      val h = (heightDp * dm.density).toInt().coerceAtLeast(1)
      val x = (centerX - w / 2).coerceIn(0, (dm.widthPixels - w).coerceAtLeast(0))
      if (lp.width == w && lp.height == h && lp.x == x && lp.y == top) return@post
      lp.width = w
      lp.height = h
      lp.x = x
      lp.y = top
      update(ctx, v, lp)
    }
  }

  fun hide(ctx: Context) {
    main.post { removeNow(ctx.applicationContext, resumeWake = true) }
  }

  /** Removes the window now (main thread) and, when closing for good, gives the mic back to "Hey ROOSTER". */
  private fun removeNow(app: Context, resumeWake: Boolean) {
    main.removeCallbacks(watchdog)
    stopKeepAlive(app)
    hideTarget(app)
    val v = view
    view = null
    params = null
    try { surface?.stop() } catch (_: Exception) { }
    surface = null
    if (v != null) {
      try { app.getSystemService(WindowManager::class.java).removeView(v) } catch (_: Exception) { }
    }
    if (resumeWake && WakeWordService.status != "off") {
      try { WakeWordService.send(app, WakeWordService.ACTION_RESUME) } catch (_: Exception) { }
    }
  }

  private fun update(ctx: Context, v: View, lp: WindowManager.LayoutParams) {
    try { ctx.applicationContext.getSystemService(WindowManager::class.java).updateViewLayout(v, lp) } catch (_: Exception) { }
  }

  // ------------------------------------------------------------------ drag-to-✕ target

  private var target: View? = null
  private var targetParams: WindowManager.LayoutParams? = null

  private fun showTarget(app: Context) {
    if (target != null) return
    val d = app.resources.displayMetrics.density
    val size = (76 * d).toInt()
    val circle = TextView(app).apply {
      text = "✕"
      textSize = 30f
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
      background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.argb(220, 180, 35, 24))
        setStroke((3 * d).toInt(), Color.WHITE)
      }
      contentDescription = "Close ROOSTER"
    }
    val lp = WindowManager.LayoutParams(
      size, size,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      y = (110 * d).toInt()
    }
    try {
      app.getSystemService(WindowManager::class.java).addView(circle, lp)
      target = circle
      targetParams = lp
    } catch (_: Exception) { }
  }

  private fun hideTarget(app: Context) {
    val t = target ?: return
    target = null
    targetParams = null
    try { app.getSystemService(WindowManager::class.java).removeView(t) } catch (_: Exception) { }
  }

  /** True when ROOSTER's centre is over the ✕ (bottom centre of the screen). */
  private fun overTarget(app: Context, lp: WindowManager.LayoutParams): Boolean {
    val dm = app.resources.displayMetrics
    val d = dm.density
    val tx = dm.widthPixels / 2f
    val ty = dm.heightPixels - (110 + 38) * d
    val face = START_DP * d
    val cx = lp.x + lp.width / 2f
    val cy = lp.y + face / 2f
    return hypot(cx - tx, cy - ty) < 90 * d
  }

  // ------------------------------------------------------------------ touch: drag, hold, drop on ✕

  /**
   * Handles moving and closing natively, using screen coordinates (the window itself moves).
   * Taps still reach ROOSTER (tap to talk).
   */
  @SuppressLint("ViewConstructor")
  private class DragFrame(ctx: Context) : FrameLayout(ctx) {
    private val slop = ViewConfiguration.get(ctx).scaledTouchSlop
    private var downX = 0f
    private var downY = 0f
    private var startX = 0
    private var startY = 0
    private var dragging = false
    private val longPress = Runnable {
      if (!dragging) {
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        hide(context)
      }
    }

    override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          downX = e.rawX; downY = e.rawY
          startX = params?.x ?: 0; startY = params?.y ?: 0
          dragging = false
          // Press and hold on the face (top part of the window) closes ROOSTER.
          if (e.y < START_DP * resources.displayMetrics.density) postDelayed(longPress, LONG_PRESS_MS)
        }
        MotionEvent.ACTION_MOVE -> {
          if (!dragging && (abs(e.rawX - downX) > slop || abs(e.rawY - downY) > slop)) {
            dragging = true
            removeCallbacks(longPress)
            showTarget(context.applicationContext)
          }
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> removeCallbacks(longPress)
      }
      return dragging
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
      val lp = params ?: return false
      when (e.actionMasked) {
        MotionEvent.ACTION_MOVE -> {
          val dm = resources.displayMetrics
          lp.x = (startX + (e.rawX - downX).toInt()).coerceIn(0, (dm.widthPixels - lp.width).coerceAtLeast(0))
          lp.y = (startY + (e.rawY - downY).toInt()).coerceIn(0, (dm.heightPixels - lp.height).coerceAtLeast(0))
          update(context, this, lp)
          target?.alpha = if (overTarget(context, lp)) 1f else 0.75f
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          removeCallbacks(longPress)
          val drop = overTarget(context, lp)
          hideTarget(context.applicationContext)
          dragging = false
          if (drop) {
            performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            hide(context)
          } else {
            centerX = lp.x + lp.width / 2
            top = lp.y
          }
        }
      }
      return true
    }
  }

  private fun statusBarHeight(ctx: Context): Int {
    val id = ctx.resources.getIdentifier("status_bar_height", "dimen", "android")
    return if (id > 0) ctx.resources.getDimensionPixelSize(id) else 0
  }
}
