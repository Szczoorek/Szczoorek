package pl.szczoorek.taniedzialki

import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import androidx.recyclerview.widget.RecyclerView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.work.Configuration
import androidx.work.ListenableWorker
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.TestWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import com.google.android.material.chip.Chip
import com.google.android.material.tabs.TabLayout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import pl.szczoorek.taniedzialki.core.Fetcher
import java.io.File
import java.io.IOException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors

@RunWith(RobolectricTestRunner::class)
@Config(application = TestApp::class)
class AppTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun card(id: Int, slug: String, price: Int, area: Int, place: String, text: String) = """
        <div data-offer-card data-id="$id"><p><span class="font-bold">$price</span> <span>zł</span></p>
        <p><span class="font-bold">$area</span> <span>m²</span></p>
        <a href="/o/dzialka-$slug-x$id"><span class="line-clamp-1">$place</span></a>
        <p class="line-clamp-4">$text</p></div>"""

    private val base = card(1, "rolna-darlowo-zakrzewo", 11500, 500, "Zakrzewo", "Działki rolne, idealne pod rekreację: domek na kołach, holenderski, kamper. Pełna własność z księgą wieczystą.") +
        card(2, "rolno-budowlana-rabino-batyn", 20000, 2200, "Batyń", "Oferuję na sprzedaż lub dzierżawę działkę. Dostęp do drogi, dogodny dojazd.") +
        card(3, "rod-koszalin", 14000, 350, "Koszalin Jamno", "ROD Jamno") +
        card(4, "rolna-bialogard-redlino", 30000, 9700, "Redlino", "Działka rolna przy lesie, dojazd drogą gminną.")
    private val auction = "<table><tr><th>Obręb</th><th>Rodzaj</th></tr><tr><th>" +
        LocalDate.now().plusDays(9).format(DateTimeFormatter.ofPattern("d.MM.yyyy")) + "</th></tr>" +
        "<tr><td>13:00</td><td>koszaliński</td><td>Polanów</td><td>Komorowo</td><td>sprzedaż</td><td>ustny, nieograniczony</td><td>0,2894 ha</td><td><a href='/oferta/abc'>o</a></td></tr></table>"

    private fun site(cards: String) = Fetcher { url ->
        when {
            "adresowo" in url -> cards
            "parselo" in url -> auction
            else -> throw IOException("wyłączone w teście")
        }
    }

    private fun runWorker(f: Fetcher): ListenableWorker.Result {
        RefreshWorker.fetcher = f
        RefreshWorker.pauseMs = 0
        return TestWorkerBuilder<RefreshWorker>(context, Executors.newSingleThreadExecutor()).build().doWork()
    }

    @Before fun setUp() {
        WorkManagerTestInitHelper.initializeTestWorkManager(
            context, Configuration.Builder().setExecutor(SynchronousExecutor()).build(),
        )
        File(context.filesDir, "oferty.json").delete()
    }

    @Test fun `codzienne odswiezanie jest zaplanowane co 24 godziny i tylko raz`() {
        repeat(2) { RefreshWorker.scheduleDaily(context) }
        val info = WorkManager.getInstance(context).getWorkInfosForUniqueWork(RefreshWorker.DAILY).get().single()
        assertEquals(WorkInfo.State.ENQUEUED, info.state)
        assertEquals(24 * 60 * 60 * 1000L, info.periodicityInfo!!.repeatIntervalMillis)
        assertTrue(info.initialDelayMillis <= 24 * 60 * 60 * 1000L)
    }

    @Test fun `powiadomienie dopiero o nowych dzialkach`() {
        shadowOf(context as android.app.Application).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
        val sent = shadowOf(context.getSystemService(NotificationManager::class.java))
        assertEquals(ListenableWorker.Result.success(), runWorker(site(base)))
        assertEquals(0, sent.size())
        runWorker(site(base))
        assertEquals(0, sent.size())
        runWorker(site(base + card(9, "rolna-dygowo-jazy", 13000, 800, "Jazy", "Nowa")))
        assertEquals("Nowe tanie działki: 1", sent.allNotifications.single().extras.getString("android.title"))
    }

    @Test fun `brak internetu nie kasuje listy`() {
        runWorker(site(base))
        val before = Store(context).load()
        assertEquals(ListenableWorker.Result.retry(), runWorker { throw IOException("brak sieci") })
        assertEquals(before.items, Store(context).load().items)
        assertEquals(before.lastSuccess, Store(context).load().lastSuccess)
    }

    @Test fun `ekran - lista, filtry, ulubione, kowr`() = screen("jasny")

    @Test @Config(qualifiers = "+night") fun `ekran ciemny`() = screen("ciemny")

    private fun screen(name: String) {
        runWorker(site(base))
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            s.onActivity { a ->
                val list = a.findViewById<RecyclerView>(R.id.list)
                shot(a.window.decorView, "$name-1-dzialki")
                assertEquals(3, list.adapter!!.itemCount)
                a.findViewById<Chip>(R.id.chipRod).performClick()
                idle()
                assertEquals(4, list.adapter!!.itemCount)
                a.findViewById<Chip>(R.id.chipRod).performClick()
                idle()
                list.findViewHolderForAdapterPosition(0)!!.itemView.findViewById<View>(R.id.favoriteButton).performClick()
                idle()
                assertEquals(listOf("adr:1"), Store(context).load().items.filter { it.favorite }.map { it.listing.id })
                a.findViewById<TabLayout>(R.id.tabs).getTabAt(2)!!.select()
                shot(a.window.decorView, "$name-2-kowr")
                assertEquals(1, list.adapter!!.itemCount)
            }
            runWorker(site(base.replace("data-id=\"1\"", "data-id=\"77\"").replace("Zakrzewo", "Inna").replace("11500", "12500")))
            s.recreate()
            s.onActivity { a ->
                a.findViewById<TabLayout>(R.id.tabs).getTabAt(1)!!.select()
                shot(a.window.decorView, "$name-3-ulubione")
                assertEquals(1, a.findViewById<RecyclerView>(R.id.list).adapter!!.itemCount)
            }
        }
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun shot(v: View, name: String) {
        repeat(5) { Thread.sleep(30); idle() }
        val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
        v.draw(Canvas(bmp))
        val f = File("build/zrzuty/$name.png").apply { parentFile!!.mkdirs() }
        f.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}

/** Bez planowania pracy przy starcie; testy same ustawiają WorkManager. */
class TestApp : android.app.Application() {
    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            android.app.NotificationChannel(RefreshWorker.CHANNEL, "t", NotificationManager.IMPORTANCE_DEFAULT),
        )
    }
}
