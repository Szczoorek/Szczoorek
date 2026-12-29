package pl.szczoorek.taniedzialki

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(RefreshWorker.CHANNEL, getString(R.string.channel), NotificationManager.IMPORTANCE_DEFAULT),
        )
        RefreshWorker.scheduleDaily(this)
    }
}
