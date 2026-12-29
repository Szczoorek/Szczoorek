package pl.szczoorek.taniedzialki

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import pl.szczoorek.taniedzialki.core.Crawler
import pl.szczoorek.taniedzialki.core.Fetcher
import pl.szczoorek.taniedzialki.core.HttpFetcher
import pl.szczoorek.taniedzialki.core.Kind
import pl.szczoorek.taniedzialki.core.Show
import pl.szczoorek.taniedzialki.core.State
import pl.szczoorek.taniedzialki.core.Sync
import pl.szczoorek.taniedzialki.core.Tracked
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

/** Pobiera oferty ze wszystkich stron, zapisuje je i powiadamia o nowych. */
class RefreshWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        // Codzienne i ręczne odświeżenie nie powinny iść jednocześnie.
        if (!running.tryLock()) return Result.success()
        try {
            return refresh()
        } catch (e: InterruptedException) {
            return Result.retry()
        } finally {
            running.unlock()
        }
    }

    private fun refresh(): Result {
        val http = fetcher
        val guarded = Fetcher { url ->
            if (isStopped) throw InterruptedException()
            http.get(url)
        }
        val crawl = Crawler(guarded, pauseMs, onError = { k, e -> Log.w(TAG, "Nie pobrano: $k", e) })
            .run { done, total -> setProgressAsync(workDataOf(DONE to done, TOTAL to total)) }

        val store = Store(applicationContext)
        val now = System.currentTimeMillis()
        var before = State()
        val after = store.update { old ->
            before = old
            Sync.merge(old, crawl, now, LocalDate.now().toString())
        }
        if (crawl.succeeded.isEmpty()) {
            return if (runAttemptCount < 2) Result.retry() else Result.failure()
        }
        if (store.firstSync == 0L) store.firstSync = now
        else notifyNew(Show.news(before, after, store.filters))
        return Result.success()
    }

    @SuppressLint("MissingPermission")
    private fun notifyNew(news: List<Tracked>) {
        val ctx = applicationContext
        if (news.isEmpty()) return
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(
                ctx, Manifest.permission.POST_NOTIFICATIONS,
            ) != PackageManager.PERMISSION_GRANTED
        ) return
        val lines = news.take(6).map { t ->
            val l = t.listing
            if (l.kind == Kind.KOWR) "KOWR ${l.auctionDate}: ${l.place}"
            else "${Format.price(l.price)} · ${Format.area(l.areaM2)} · ${l.place}"
        }
        val style = NotificationCompat.InboxStyle().also { s -> lines.forEach(s::addLine) }
        val open = PendingIntent.getActivity(
            ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        NotificationManagerCompat.from(ctx).notify(
            1,
            NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_pin)
                .setContentTitle(ctx.getString(R.string.new_offers, news.size))
                .setContentText(lines.first())
                .setStyle(style)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build(),
        )
    }

    companion object {
        const val CHANNEL = "nowe"
        const val NOW = "teraz"
        const val DAILY = "codziennie"
        const val DONE = "done"
        const val TOTAL = "total"
        private const val TAG = "RefreshWorker"
        private val running = ReentrantLock()

        /** Podmieniane w testach. */
        internal var fetcher: Fetcher = HttpFetcher()
        internal var pauseMs = 700L

        private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun scheduleDaily(context: Context) {
            val now = LocalDateTime.now()
            var next = now.toLocalDate().atTime(7, 0)
            if (!next.isAfter(now)) next = next.plusDays(1)
            val request = PeriodicWorkRequest.Builder(RefreshWorker::class.java, 24, TimeUnit.HOURS)
                .setInitialDelay(Duration.between(now, next).toMinutes(), TimeUnit.MINUTES)
                .setConstraints(online)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(DAILY, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        fun refreshNow(context: Context) {
            val request = OneTimeWorkRequest.Builder(RefreshWorker::class.java).setConstraints(online).build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.KEEP, request)
        }
    }
}
