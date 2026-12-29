package pl.szczoorek.taniedzialki

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.work.WorkInfo
import androidx.work.WorkManager
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import com.google.android.material.tabs.TabLayout
import pl.szczoorek.taniedzialki.core.Filters
import pl.szczoorek.taniedzialki.core.Show
import pl.szczoorek.taniedzialki.core.State
import pl.szczoorek.taniedzialki.core.Sync
import pl.szczoorek.taniedzialki.core.Tracked
import pl.szczoorek.taniedzialki.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {
    private lateinit var b: ActivityMainBinding
    private lateinit var store: Store
    private lateinit var adapter: OfferAdapter
    private var state = State()
    private var busy = false
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        b = ActivityMainBinding.inflate(layoutInflater)
        setContentView(b.root)
        ViewCompat.setOnApplyWindowInsetsListener(b.root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right)
            b.list.updatePadding(bottom = bars.bottom + resources.getDimensionPixelSize(R.dimen.list_bottom))
            insets
        }
        store = Store(this)
        adapter = OfferAdapter({ store.firstSync }, ::openOffer, ::openMap, ::toggleFavorite)
        b.list.layoutManager = LinearLayoutManager(this)
        b.list.adapter = adapter

        listOf(R.string.tab_offers, R.string.tab_favorites, R.string.tab_auctions).forEach {
            b.tabs.addTab(b.tabs.newTab().setText(it), false)
        }
        b.tabs.getTabAt(savedInstanceState?.getInt(TAB) ?: 0)?.select()
        b.tabs.addOnTabSelectedListener(object : TabLayout.OnTabSelectedListener {
            override fun onTabSelected(tab: TabLayout.Tab) { render(); b.list.scrollToPosition(0) }
            override fun onTabUnselected(tab: TabLayout.Tab) = Unit
            override fun onTabReselected(tab: TabLayout.Tab) { b.list.smoothScrollToPosition(0) }
        })
        b.toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.refresh -> { RefreshWorker.refreshNow(this); true }
                R.id.about -> { about(); true }
                else -> false
            }
        }
        b.swipe.setOnRefreshListener { RefreshWorker.refreshNow(this) }
        setUpChips()

        val work = WorkManager.getInstance(this)
        work.getWorkInfosForUniqueWorkLiveData(RefreshWorker.NOW).observe(this) { onWork(it.firstOrNull()) }
        // Dzienne odświeżenie w tle też ma od razu zmienić listę na ekranie.
        work.getWorkInfosForUniqueWorkLiveData(RefreshWorker.DAILY).observe(this) { reload() }

        reload()
        if (savedInstanceState == null) {
            if (System.currentTimeMillis() - state.lastSuccess > Sync.DAY) RefreshWorker.refreshNow(this)
            if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    override fun onResume() {
        super.onResume()
        reload()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(TAB, b.tabs.selectedTabPosition)
    }

    private fun onWork(info: WorkInfo?) {
        val wasBusy = busy
        busy = info?.state == WorkInfo.State.RUNNING
        val waiting = info?.state == WorkInfo.State.ENQUEUED || info?.state == WorkInfo.State.BLOCKED
        val total = info?.progress?.getInt(RefreshWorker.TOTAL, 0) ?: 0
        b.progress.isVisible = busy
        b.progress.isIndeterminate = total == 0
        if (total > 0) {
            b.progress.max = total
            b.progress.setProgressCompat(info!!.progress.getInt(RefreshWorker.DONE, 0), true)
        }
        b.swipe.isRefreshing = false
        when {
            busy -> b.toolbar.setSubtitle(R.string.refreshing)
            waiting -> b.toolbar.setSubtitle(R.string.waiting_for_network)
            else -> reload()
        }
        if (wasBusy && info?.state == WorkInfo.State.FAILED) {
            Snackbar.make(b.root, R.string.refresh_failed, Snackbar.LENGTH_LONG).show()
        }
        if (b.empty.isVisible) render()
    }

    private fun reload() {
        state = store.load()
        if (!busy) {
            b.toolbar.subtitle = when {
                state.lastSuccess == 0L -> getString(R.string.never_refreshed)
                state.failedSources.isEmpty() -> getString(R.string.refreshed, Format.moment(state.lastSuccess))
                else -> getString(R.string.refreshed_partly, Format.moment(state.lastSuccess), state.failedSources.size)
            }
        }
        render()
    }

    private fun render() {
        val f = store.filters
        val offers = Show.offers(state, f)
        val favorites = Show.favorites(state)
        val auctions = Show.auctions(state, f)
        val tab = b.tabs.selectedTabPosition
        val shown = when (tab) { 1 -> favorites; 2 -> auctions; else -> offers }
        b.tabs.getTabAt(0)?.text = getString(R.string.tab_count, getString(R.string.tab_offers), offers.size)
        b.tabs.getTabAt(1)?.text = getString(R.string.tab_count, getString(R.string.tab_favorites), favorites.size)
        b.tabs.getTabAt(2)?.text = getString(R.string.tab_count, getString(R.string.tab_auctions), auctions.size)
        b.chipPrice.isVisible = tab == 0
        b.chipArea.isVisible = tab == 0
        b.chipRod.isVisible = tab == 0
        b.chips.isVisible = tab != 1
        b.chipPrice.text = f.maxPrice?.let { getString(R.string.up_to, Format.price(it)) } ?: getString(R.string.any_price)
        b.chipKm.text = getString(R.string.up_to_km, f.maxKm)
        b.chipArea.text = if (f.minArea == 0) getString(R.string.any_area) else getString(R.string.from, Format.area(f.minArea))
        b.chipRod.isChecked = f.hideRod
        adapter.submitList(shown)
        b.empty.isVisible = shown.isEmpty()
        b.empty.setText(
            when {
                state.lastSuccess == 0L && busy -> R.string.empty_first
                state.lastSuccess == 0L -> R.string.empty_never
                tab == 1 -> R.string.empty_favorites
                tab == 2 -> R.string.empty_auctions
                else -> R.string.empty_offers
            },
        )
    }

    private fun setUpChips() {
        b.chipPrice.setOnClickListener {
            choose(R.string.max_price, PRICES, store.filters.maxPrice ?: 0,
                { if (it == 0) getString(R.string.any_price) else getString(R.string.up_to, Format.price(it)) },
                { f, v -> f.copy(maxPrice = v.takeIf { it > 0 }) })
        }
        b.chipKm.setOnClickListener {
            choose(R.string.max_distance, KILOMETERS, store.filters.maxKm, { getString(R.string.up_to_km, it) }, { f, v -> f.copy(maxKm = v) })
        }
        b.chipArea.setOnClickListener {
            choose(R.string.min_area, AREAS, store.filters.minArea,
                { if (it == 0) getString(R.string.any_area) else getString(R.string.from, Format.area(it)) }, { f, v -> f.copy(minArea = v) })
        }
        b.chipRod.setOnClickListener { setFilters(store.filters.copy(hideRod = b.chipRod.isChecked)) }
    }

    private fun choose(title: Int, values: List<Int>, current: Int, label: (Int) -> String, apply: (Filters, Int) -> Filters) {
        MaterialAlertDialogBuilder(this).setTitle(title)
            .setSingleChoiceItems(values.map(label).toTypedArray(), values.indexOf(current)) { d, i ->
                setFilters(apply(store.filters, values[i]))
                d.dismiss()
            }.show()
    }

    private fun setFilters(f: Filters) {
        store.filters = f
        render()
    }

    private fun toggleFavorite(t: Tracked) {
        state = store.update { s ->
            s.copy(items = s.items.mapNotNull {
                when {
                    it.listing.id != t.listing.id -> it
                    it.favorite && it.gone -> null
                    else -> it.copy(favorite = !it.favorite)
                }
            })
        }
        render()
    }

    private fun openOffer(t: Tracked) = open(Uri.parse(t.listing.url))

    private fun openMap(t: Tracked) {
        val l = t.listing
        val query = if (l.lat != null && l.lon != null) "${l.lat},${l.lon}" else "${l.place}, zachodniopomorskie"
        open(Uri.parse("https://www.google.com/maps/search/?api=1&query=" + Uri.encode(query)))
    }

    private fun open(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: ActivityNotFoundException) {
            Snackbar.make(b.root, R.string.no_browser, Snackbar.LENGTH_LONG).show()
        }
    }

    private fun about() {
        MaterialAlertDialogBuilder(this).setTitle(R.string.about).setMessage(R.string.about_text)
            .setPositiveButton(android.R.string.ok, null).show()
    }

    private companion object {
        const val TAB = "tab"
        val PRICES = listOf(10_000, 15_000, 20_000, 30_000, 50_000, 80_000, 100_000, 0)
        val KILOMETERS = listOf(10, 20, 30, 40, 60)
        val AREAS = listOf(0, 300, 500, 1000, 3000)
    }
}
