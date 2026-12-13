package com.mirva.ahmedpaper

import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import com.getcapacitor.BridgeActivity

/**
 * MIRVA — Ahmed's Paper (com.mirva.ahmedpaper) Native Android Host Activity.
 * - Registers the AhmedPaperNative Capacitor plugin before bridge creation.
 * - Disables WebView built-in long-press haptics so only controlled 18ms pulses fire.
 * - Routes hardware/gesture back presses to JS via the `mirva:nativeBack` window event.
 * - Forwards cold-start and warm-start ACTION_VIEW / ACTION_SEND / ACTION_SEND_MULTIPLE intents.
 */
class MainActivity : BridgeActivity() {

    private var lastHandledIntentHash: Int = 0
    private var hasCompletedOnCreate: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AhmedPaperPlugin::class.java)
        super.onCreate(savedInstanceState)

        configureEdgeToEdgeCutout()
        configureWebViewHaptics()
        registerNativeBackHandler()
        forwardIncomingIntent(intent, isWarmResume = false)
        hasCompletedOnCreate = true
    }

    /**
     * Enables true edge-to-edge display cutout rendering so hiding the Android status bar
     * in immersive reader mode never leaves a gray bar at the top of the screen.
     */
    private fun configureEdgeToEdgeCutout() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
    }

    override fun onResume() {
        super.onResume()
        if (hasCompletedOnCreate) {
            bridge?.webView?.post {
                bridge?.webView?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mirva:appResume'));",
                    null
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        forwardIncomingIntent(intent, isWarmResume = hasCompletedOnCreate)
    }

    private fun configureWebViewHaptics() {
        bridge?.webView?.apply {
            isHapticFeedbackEnabled = false
            isLongClickable = false
            setOnLongClickListener { true }
        }
    }

    private fun registerNativeBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val webView = bridge?.webView
                if (webView != null) {
                    webView.post {
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('mirva:nativeBack'));",
                            null
                        )
                    }
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun forwardIncomingIntent(incomingIntent: Intent?, isWarmResume: Boolean) {
        if (incomingIntent == null) return
        val action = incomingIntent.action ?: return
        if (
            action != Intent.ACTION_VIEW &&
            action != Intent.ACTION_SEND &&
            action != Intent.ACTION_SEND_MULTIPLE
        ) {
            return
        }

        val intentHash = System.identityHashCode(incomingIntent)
        if (intentHash == lastHandledIntentHash) {
            return
        }
        lastHandledIntentHash = intentHash

        val queuedItems = AhmedPaperPlugin.enqueueIncomingIntent(incomingIntent)
        if (queuedItems.isNotEmpty() && isWarmResume) {
            val pluginHandle = bridge?.getPlugin("AhmedPaperNative")
            val pluginInstance = pluginHandle?.instance as? AhmedPaperPlugin
            pluginInstance?.dispatchWarmIncomingDocuments(queuedItems)
        }
    }
}
