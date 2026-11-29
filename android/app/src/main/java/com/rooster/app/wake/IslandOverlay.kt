package com.rooster.app.wake

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.PixelFormat
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import com.facebook.react.ReactApplication
import com.facebook.react.interfaces.fabric.ReactSurface
import kotlin.math.abs

/**
 * Floating ROOSTER: just the face, floating over the home screen and any app, with what is being
 * said shown underneath (React Native component "RoosterIsland", same voice logic as the app).
 * The window is exactly the size of the face + caption, so the rest of the screen stays touchable.
 * Drag the face to move it anywhere; a tap goes to ROOSTER (talk). Needs "Display over other apps".
 */
object IslandOverlay {
  private const val TAG = "RoosterIsland"
  private const val START_DP = 96
  private val main = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var surface: ReactSurface? = null
  private var params: WindowManager.LayoutParams? = null
  /** Where ROOSTER is: centre x and top y of the window, in pixels. Kept when the caption changes size. */
  private var centerX = -1
  private var top = -1

  fun isShowing() = view != null

  /** Shows ROOSTER, or tells an open one that the wake word was heard again. */
  fun show(ctx: Context) {
    main.post {
      val app = ctx.applicationContext
      if (view != null) {
        emit(app, "RoosterIsland.wake")
        return@post
      }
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
      } catch (e: Exception) {
        Log.e(TAG, "Could not show ROOSTER: ${e.message}")
        hide(app)
      }
    }
  }

  /** The island measured its content (dp): fit the window to it, keeping ROOSTER where it is. */
  fun resize(ctx: Context, widthDp: Double, heightDp: Double) {
    main.post {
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
    main.post {
      val v = view
      view = null
      params = null
      try { surface?.stop() } catch (_: Exception) { }
      surface = null
      if (v != null) {
        try { ctx.applicationContext.getSystemService(WindowManager::class.java).removeView(v) } catch (_: Exception) { }
      }
    }
  }

  private fun update(ctx: Context, v: View, lp: WindowManager.LayoutParams) {
    try { ctx.applicationContext.getSystemService(WindowManager::class.java).updateViewLayout(v, lp) } catch (_: Exception) { }
  }

  /**
   * Lets the user drag ROOSTER around using screen coordinates (the window itself moves, so React
   * Native's own touch positions can't be used). Small movements stay taps for ROOSTER.
   */
  @SuppressLint("ViewConstructor")
  private class DragFrame(ctx: Context) : FrameLayout(ctx) {
    private val slop = ViewConfiguration.get(ctx).scaledTouchSlop
    private var downX = 0f
    private var downY = 0f
    private var startX = 0
    private var startY = 0
    private var dragging = false

    override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          downX = e.rawX; downY = e.rawY
          startX = params?.x ?: 0; startY = params?.y ?: 0
          dragging = false
        }
        MotionEvent.ACTION_MOVE -> {
          if (!dragging && (abs(e.rawX - downX) > slop || abs(e.rawY - downY) > slop)) dragging = true
        }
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
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          centerX = lp.x + lp.width / 2
          top = lp.y
          dragging = false
        }
      }
      return true
    }
  }

  private fun emit(app: Context, event: String) {
    try {
      (app as ReactApplication).reactHost?.currentReactContext?.emitDeviceEvent(event, null)
    } catch (_: Exception) { }
  }

  private fun statusBarHeight(ctx: Context): Int {
    val id = ctx.resources.getIdentifier("status_bar_height", "dimen", "android")
    return if (id > 0) ctx.resources.getDimensionPixelSize(id) else 0
  }
}
