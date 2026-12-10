package com.chatwoot.calls

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

class LocalNotificationService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    synchronized(Companion) {
      if (!requested) {
        requested = false
        stopping = true
        running = false
        stopSelf()
        return START_NOT_STICKY
      }
      try {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Notificações locais", NotificationManager.IMPORTANCE_MIN))
        }
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        val open = launch?.let {
          PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
          .setSmallIcon(R.drawable.cw_notification_logo)
          .setContentTitle("Chatwoot conectado")
          .setContentIntent(open)
          .setOngoing(true)
          .setSilent(true)
          .setPriority(NotificationCompat.PRIORITY_LOW)
          .setOnlyAlertOnce(true)
          .build()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
        running = true
      } catch (_: SecurityException) {
        requested = false
        stopping = true
        stopSelf()
      } catch (_: IllegalStateException) {
        requested = false
        stopping = true
        stopSelf()
      }
    }
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    synchronized(Companion) {
      requested = false
      running = false
      stopping = true
      stopSelf()
    }
  }

  override fun onDestroy() {
    synchronized(Companion) {
      requested = false
      running = false
      stopping = false
      if (!sessionCleared) ConversationCards.clearSession(applicationContext)
    }
    super.onDestroy()
  }

  companion object {
    // Android keeps the importance of existing channels on upgrade.
    private const val CHANNEL_ID = "cw_local_notification_service_silent"
    private const val NOTIFICATION_ID = 10482
    private var requested = false
    private var running = false
    private var stopping = false
    private var sessionCleared = false

    @Synchronized fun start(context: Context): Boolean {
      if (requested) return true
      if (stopping) return false
      if (!AppVisibility.foreground || !NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
      requested = true
      sessionCleared = false
      return try {
        ContextCompat.startForegroundService(context, Intent(context, LocalNotificationService::class.java))
        true
      } catch (_: SecurityException) {
        requested = false
        false
      } catch (_: IllegalStateException) {
        requested = false
        false
      }
    }

    @Synchronized fun stop(context: Context) {
      if (!requested && !running) return
      requested = false
      running = false
      stopping = true
      if (!context.stopService(Intent(context, LocalNotificationService::class.java))) stopping = false
      ConversationCards.clearSession(context)
      sessionCleared = true
    }

    @Synchronized fun isRunning(): Boolean = requested

    @Synchronized fun publish(context: Context, data: Map<String, String>) {
      if (running && requested) ConversationCards.receive(context, data)
    }
  }
}
