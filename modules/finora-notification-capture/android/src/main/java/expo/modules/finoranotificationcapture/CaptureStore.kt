package expo.modules.finoranotificationcapture

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** One payment-looking notification, exactly as posted. Parsing happens in JS. */
data class CapturedNotification(
  val packageName: String,
  val title: String,
  val text: String,
  val postedAt: Long
) {
  fun toMap(): Map<String, Any?> = mapOf(
    "package" to packageName,
    "title" to title,
    "text" to text,
    // JS numbers are doubles; epoch milliseconds fit exactly.
    "postedAt" to postedAt.toDouble()
  )
}

/**
 * Queue of notifications waiting for JS, kept in SharedPreferences so items
 * posted while the app is closed survive until the next drain.
 */
object CaptureStore {
  private const val PREFS = "finora_notification_capture"
  private const val KEY_PENDING = "pending"
  private const val MAX_ITEMS = 200
  private val lock = Any()

  /** Set while JS listens for new items; called on the listener service's thread. */
  @Volatile
  var listener: ((CapturedNotification) -> Unit)? = null

  fun add(context: Context, item: CapturedNotification) {
    synchronized(lock) {
      val items = read(context)
      // The same notification is often re-posted when it is updated; keep one copy.
      if (items.any { it.packageName == item.packageName && it.text == item.text && it.title == item.title }) return
      items.add(item)
      write(context, items.takeLast(MAX_ITEMS))
    }
    listener?.invoke(item)
  }

  fun drain(context: Context): List<Map<String, Any?>> {
    synchronized(lock) {
      val items = read(context)
      write(context, emptyList())
      return items.map { it.toMap() }
    }
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun read(context: Context): MutableList<CapturedNotification> {
    val raw = prefs(context).getString(KEY_PENDING, null) ?: return mutableListOf()
    val out = mutableListOf<CapturedNotification>()
    try {
      val array = JSONArray(raw)
      for (i in 0 until array.length()) {
        val o = array.optJSONObject(i) ?: continue
        out.add(
          CapturedNotification(
            o.optString("package"),
            o.optString("title"),
            o.optString("text"),
            o.optLong("postedAt")
          )
        )
      }
    } catch (e: Exception) {
      // A corrupt queue is dropped rather than crashing the listener.
    }
    return out
  }

  private fun write(context: Context, items: List<CapturedNotification>) {
    val array = JSONArray()
    for (item in items) {
      array.put(
        JSONObject()
          .put("package", item.packageName)
          .put("title", item.title)
          .put("text", item.text)
          .put("postedAt", item.postedAt)
      )
    }
    prefs(context).edit().putString(KEY_PENDING, array.toString()).apply()
  }
}
