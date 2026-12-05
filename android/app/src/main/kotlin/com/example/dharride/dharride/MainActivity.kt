package com.example.dharride.dharride

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        private const val CHANNEL_NAME = "com.dharride/custom_notifications"
        private const val EXTRA_ACTION_ID = "dharride_action_id"
        private const val EXTRA_PAYLOAD = "dharride_payload"
        private const val EXTRA_NOTIF_ID = "dharride_notif_id"
    }

    private var methodChannel: MethodChannel? = null
    private var initialActionData: Map<String, String?>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        extractIntentAction(intent)?.let { data ->
            initialActionData = data
            val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, -1)
            if (notifId != -1) {
                NotificationManagerCompat.from(this).cancel(notifId)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val data = extractIntentAction(intent) ?: return
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, -1)
        if (notifId != -1) {
            NotificationManagerCompat.from(this).cancel(notifId)
        }
        methodChannel?.invokeMethod("onNotificationAction", data)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        methodChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL_NAME)
        methodChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "showBrandedNotification" -> {
                    try {
                        @Suppress("UNCHECKED_CAST")
                        val args = call.arguments as? Map<String, Any?> ?: emptyMap()
                        val shown = showBrandedNotification(args)
                        result.success(shown)
                    } catch (e: Exception) {
                        result.error("NOTIFICATION_ERROR", e.message, null)
                    }
                }
                "getInitialNotificationAction" -> {
                    val data = initialActionData
                    initialActionData = null
                    result.success(data)
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.dharride/app_update")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getInstalledAppVersion" -> {
                        try {
                            val pInfo = packageManager.getPackageInfo(packageName, 0)
                            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                pInfo.longVersionCode.toInt()
                            } else {
                                @Suppress("DEPRECATION")
                                pInfo.versionCode
                            }
                            result.success(
                                mapOf(
                                    "versionName" to (pInfo.versionName ?: "1.0.0"),
                                    "versionCode" to versionCode
                                )
                            )
                        } catch (e: Exception) {
                            result.error("VERSION_ERROR", e.message, null)
                        }
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun extractIntentAction(intent: Intent?): Map<String, String?>? {
        if (intent == null) return null
        val payload = intent.getStringExtra(EXTRA_PAYLOAD) ?: return null
        val actionId = intent.getStringExtra(EXTRA_ACTION_ID)
        return mapOf(
            "actionId" to actionId,
            "payload" to payload
        )
    }

    private fun showBrandedNotification(args: Map<String, Any?>): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }

        val id = (args["id"] as? Number)?.toInt() ?: 1001
        val channelId = args["channelId"] as? String ?: "dharride_rides_silent_v4"
        val channelName = args["channelName"] as? String ?: "Ride Updates"
        val channelDesc = args["channelDesc"] as? String ?: ""
        val title = args["title"] as? String ?: "DharRide"
        val body = args["body"] as? String ?: ""
        val badge = args["badge"] as? String ?: "DharRide"
        val personText = args["personText"] as? String ?: ""
        val pickupText = args["pickupText"] as? String ?: ""
        val dropText = args["dropText"] as? String ?: ""
        val fareValue = args["fareValue"] as? String ?: ""
        val colorInt = (args["color"] as? Number)?.toInt() ?: 0xFFFFC107.toInt()
        val playSound = args["playSound"] as? Boolean ?: true
        val enableVibration = args["enableVibration"] as? Boolean ?: true
        val groupKey = args["groupKey"] as? String ?: "com.dharride.notifications"
        val payload = args["payload"] as? String ?: "{}"

        ensureNotificationChannel(channelId, channelName, channelDesc, enableVibration)

        // 1. Collapsed RemoteViews
        val collapsedView = RemoteViews(packageName, R.layout.notification_dharride_collapsed).apply {
            setTextViewText(R.id.notif_title, title)
            setTextViewText(R.id.notif_body, body)
            setTextViewText(R.id.notif_badge, badge)
        }

        // 2. Expanded RemoteViews
        val expandedView = RemoteViews(packageName, R.layout.notification_dharride_expanded).apply {
            setTextViewText(R.id.notif_title, title)
            setTextViewText(R.id.notif_body, body)
            setTextViewText(R.id.notif_badge, badge)

            val hasDetails = personText.isNotEmpty() || pickupText.isNotEmpty() || dropText.isNotEmpty() || fareValue.isNotEmpty()
            setViewVisibility(R.id.notif_details_card, if (hasDetails) View.VISIBLE else View.GONE)

            val hasPersonOrFare = personText.isNotEmpty() || fareValue.isNotEmpty()
            setViewVisibility(R.id.notif_person_fare_row, if (hasPersonOrFare) View.VISIBLE else View.GONE)

            if (personText.isNotEmpty()) {
                setViewVisibility(R.id.notif_person_text, View.VISIBLE)
                setTextViewText(R.id.notif_person_text, personText)
            } else {
                setViewVisibility(R.id.notif_person_text, View.GONE)
            }

            if (fareValue.isNotEmpty()) {
                setViewVisibility(R.id.notif_fare_pill, View.VISIBLE)
                setTextViewText(R.id.notif_fare_pill, fareValue)
            } else {
                setViewVisibility(R.id.notif_fare_pill, View.GONE)
            }

            if (pickupText.isNotEmpty()) {
                setViewVisibility(R.id.notif_pickup_text, View.VISIBLE)
                setTextViewText(R.id.notif_pickup_text, pickupText)
            } else {
                setViewVisibility(R.id.notif_pickup_text, View.GONE)
            }

            if (dropText.isNotEmpty()) {
                setViewVisibility(R.id.notif_drop_text, View.VISIBLE)
                setTextViewText(R.id.notif_drop_text, dropText)
            } else {
                setViewVisibility(R.id.notif_drop_text, View.GONE)
            }
        }

        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        // Bind custom RemoteViews action buttons (Primary: #FFC107, Secondary: Outlined #FFFFFF/#FFC107)
        @Suppress("UNCHECKED_CAST")
        val actionsList = args["actions"] as? List<Map<String, Any?>> ?: emptyList()
        if (actionsList.isEmpty()) {
            expandedView.setViewVisibility(R.id.notif_actions_row, View.GONE)
        } else {
            expandedView.setViewVisibility(R.id.notif_actions_row, View.VISIBLE)

            val primaryAction = actionsList.getOrNull(0)
            val primaryId = primaryAction?.get("id") as? String
            val primaryTitle = primaryAction?.get("title") as? String
            if (primaryId != null && primaryTitle != null) {
                expandedView.setViewVisibility(R.id.notif_btn_primary, View.VISIBLE)
                expandedView.setTextViewText(R.id.notif_btn_primary, primaryTitle)
                val primaryIntent = Intent(this, MainActivity::class.java).apply {
                    this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(EXTRA_ACTION_ID, primaryId)
                    putExtra(EXTRA_PAYLOAD, payload)
                    putExtra(EXTRA_NOTIF_ID, id)
                }
                expandedView.setOnClickPendingIntent(
                    R.id.notif_btn_primary,
                    PendingIntent.getActivity(this, id * 100 + 1, primaryIntent, flags)
                )
            } else {
                expandedView.setViewVisibility(R.id.notif_btn_primary, View.GONE)
            }

            val secondaryAction = actionsList.getOrNull(1)
            val secondaryId = secondaryAction?.get("id") as? String
            val secondaryTitle = secondaryAction?.get("title") as? String
            if (secondaryId != null && secondaryTitle != null) {
                expandedView.setViewVisibility(R.id.notif_btn_secondary, View.VISIBLE)
                expandedView.setTextViewText(R.id.notif_btn_secondary, secondaryTitle)
                val secondaryIntent = Intent(this, MainActivity::class.java).apply {
                    this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(EXTRA_ACTION_ID, secondaryId)
                    putExtra(EXTRA_PAYLOAD, payload)
                    putExtra(EXTRA_NOTIF_ID, id)
                }
                expandedView.setOnClickPendingIntent(
                    R.id.notif_btn_secondary,
                    PendingIntent.getActivity(this, id * 100 + 2, secondaryIntent, flags)
                )
            } else {
                expandedView.setViewVisibility(R.id.notif_btn_secondary, View.GONE)
            }
        }

        val tapIntent = Intent(this, MainActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_PAYLOAD, payload)
            putExtra(EXTRA_NOTIF_ID, id)
        }
        val tapPendingIntent = PendingIntent.getActivity(this, id * 100, tapIntent, flags)

        val builder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_stat_dharride)
            .setColor(colorInt)
            .setContentTitle(title)
            .setContentText(body)
            .setCustomContentView(collapsedView)
            .setCustomBigContentView(expandedView)
            .setCustomHeadsUpContentView(collapsedView)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setContentIntent(tapPendingIntent)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setGroup(groupKey)
            .setSilent(true)

        NotificationManagerCompat.from(this).notify(id, builder.build())
        return true
    }

    private fun ensureNotificationChannel(
        channelId: String,
        channelName: String,
        channelDesc: String,
        enableVibration: Boolean
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        // Clean up legacy sound-enabled channels so Android Settings shows only silent channels
        val legacyChannels = listOf(
            "dharride_rides",
            "dharride_alerts",
            "dharride_rides_v2",
            "dharride_alerts_v2",
            "dharride_rides_v3",
            "dharride_alerts_v3",
            "dharride_ride_accepted_v1"
        )
        for (legacy in legacyChannels) {
            if (manager.getNotificationChannel(legacy) != null) {
                manager.deleteNotificationChannel(legacy)
            }
        }

        if (manager.getNotificationChannel(channelId) != null) return

        val importance = if (
            channelId.startsWith("dharride_rides") ||
            channelId.startsWith("dharride_ride_accepted")
        ) {
            NotificationManager.IMPORTANCE_HIGH
        } else {
            NotificationManager.IMPORTANCE_DEFAULT
        }
        val channel = NotificationChannel(channelId, channelName, importance).apply {
            description = channelDesc
            enableVibration(enableVibration)
            setShowBadge(true)
            setSound(null, null)
        }
        manager.createNotificationChannel(channel)
    }
}
