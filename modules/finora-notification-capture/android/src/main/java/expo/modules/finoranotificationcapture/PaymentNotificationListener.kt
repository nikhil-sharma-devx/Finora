package expo.modules.finoranotificationcapture

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Keeps notifications from payment, bank and SMS apps that mention an amount.
 * Everything else is ignored without being stored. Text stays on the phone.
 */
class PaymentNotificationListener : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val posted = sbn ?: return
    val packageName = posted.packageName ?: return
    if (packageName !in ALLOWED_PACKAGES) return
    val notification = posted.notification ?: return
    if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
    val extras = notification.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
      ?.toString()
      .orEmpty()
    if (text.isBlank()) return
    // Not parsing: just skips personal messages in SMS apps so they are never stored.
    if (!MONEY_MARKER.containsMatchIn(title + "\n" + text)) return
    try {
      CaptureStore.add(applicationContext, CapturedNotification(packageName, title, text, posted.postTime))
    } catch (e: Exception) {
      // Never crash the listener; a missed notification can still be added by hand.
    }
  }

  companion object {
    private val MONEY_MARKER = Regex("(₹|\\brs|\\binr|debited|credited)", RegexOption.IGNORE_CASE)

    val ALLOWED_PACKAGES = setOf(
      // UPI and wallet apps
      "com.google.android.apps.nbu.paisa.user", // Google Pay
      "com.phonepe.app",
      "net.one97.paytm",
      "in.org.npci.upiapp", // BHIM
      "com.dreamplug.androidapp", // CRED
      "in.amazon.mShop.android.shopping", // Amazon Pay
      "com.mobikwik_new",
      "com.freecharge.android",
      "money.jupiter",
      "com.epifi.paisa", // Fi
      "indwin.c3.shareapp", // slice
      // Bank apps
      "com.sbi.lotusintouch", // SBI YONO
      "com.snapwork.hdfc", // HDFC Bank
      "com.csam.icici.bank.imobile", // ICICI iMobile
      "com.axis.mobile",
      "com.msf.kbank.mobile", // Kotak
      "com.bankofbaroda.mconnect",
      "com.idfcfirstbank.optimus",
      // SMS apps showing bank SMS
      "com.google.android.apps.messaging",
      "com.samsung.android.messaging",
      "com.android.mms",
      "com.truecaller"
    )
  }
}
