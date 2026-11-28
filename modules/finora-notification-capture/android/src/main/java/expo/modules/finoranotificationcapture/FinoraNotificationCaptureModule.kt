package expo.modules.finoranotificationcapture

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FinoraNotificationCaptureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FinoraNotificationCapture")

    Events("onNotification")

    OnStartObserving("onNotification") {
      CaptureStore.listener = { item ->
        this@FinoraNotificationCaptureModule.sendEvent("onNotification", item.toMap())
      }
    }

    OnStopObserving("onNotification") {
      CaptureStore.listener = null
    }

    OnDestroy {
      CaptureStore.listener = null
    }

    Function("isPermissionGranted") {
      isPermissionGranted(context)
    }

    Function("openPermissionSettings") {
      openPermissionSettings(context)
    }

    Function("drainPending") {
      CaptureStore.drain(context)
    }
  }

  private fun listenerComponent(context: Context) = ComponentName(context, PaymentNotificationListener::class.java)

  private fun isPermissionGranted(context: Context): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
      return manager.isNotificationListenerAccessGranted(listenerComponent(context))
    }
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
    return enabled.split(":").any { ComponentName.unflattenFromString(it) == listenerComponent(context) }
  }

  private fun openPermissionSettings(context: Context) {
    val activity = appContext.currentActivity
    val starter: Context = activity ?: context
    val flags = if (activity == null) Intent.FLAG_ACTIVITY_NEW_TASK else 0
    // Android 11+ can open Finora's own switch directly; older versions show the list of apps.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      try {
        val detail = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
          .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listenerComponent(context).flattenToString())
          .addFlags(flags)
        starter.startActivity(detail)
        return
      } catch (e: Exception) {
        // Some OEM builds lack the detail screen; fall through to the list.
      }
    }
    starter.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(flags))
  }
}
