package pl.szczoorek.taniedzialki.core

import kotlin.math.abs

data class Crawl(val listings: List<Listing>, val failed: Set<String>, val succeeded: Set<String>)

object Sync {
    const val DAY = 24 * 60 * 60 * 1000L
    /** Tak długo trzymamy stare wpisy ze strony, której nie da się pobrać. */
    const val KEEP_WHEN_FAILED = 3 * DAY

    private val rank = listOf("Adresowo", "Morizon", "OLX", "Otodom")
    private fun rank(l: Listing) = rank.indexOf(l.portal).let { if (it < 0) rank.size else it }

    /** Łączy to samo ogłoszenie z kilku portali i uzupełnia brakujące położenie. */
    fun combine(all: List<Listing>): List<Listing> {
        val byId = LinkedHashMap<String, Listing>()
        for (l in all) {
            val other = byId[l.id]
            byId[l.id] = when {
                other == null -> l
                else -> {
                    val main = if (l.description.length > other.description.length) l else other
                    val extra = if (main === l) other else l
                    main.copy(lat = main.lat ?: extra.lat, lon = main.lon ?: extra.lon, gmina = main.gmina ?: extra.gmina)
                }
            }
        }
        val villages = byId.values.filter { it.lat != null && it.lon != null && it.gmina != null }
            .groupBy { it.gmina to village(it) }
            .mapValues { (_, v) -> Point(v.map { it.lat!! }.average(), v.map { it.lon!! }.average()) }
        val located = byId.values.map { l ->
            if (l.lat != null || l.gmina == null) l
            else villages[l.gmina to village(l)]?.let { l.copy(lat = it.lat, lon = it.lon) } ?: l
        }
        val groups = mutableListOf<MutableList<Listing>>()
        val index = HashMap<Any, MutableList<MutableList<Listing>>>()
        for (l in located.sortedBy(::rank)) {
            val bucket = index.getOrPut(if (l.price == null) l.id else l.price) { mutableListOf() }
            val group = bucket.firstOrNull { same(it.first(), l) }
            if (group != null) group += l else mutableListOf(l).also { bucket += it; groups += it }
        }
        return groups.map { g ->
            // Jeśli którekolwiek z tych samych ogłoszeń mówi o ROD, to jest to ROD.
            val main = g.first()
            val kind = if (g.any { it.kind == Kind.ROD }) Kind.ROD
            else g.firstOrNull { it.kind != Kind.INNA }?.kind ?: main.kind
            main.copy(kind = kind, memberIds = g.map { it.id }.toSet())
        }
    }

    private fun village(l: Listing) = Geo.slug(l.place.substringBefore(','))

    private fun same(a: Listing, b: Listing): Boolean {
        if (a.kind == Kind.KOWR || b.kind == Kind.KOWR || a.price != b.price) return false
        val x = a.areaM2 ?: return false
        val y = b.areaM2 ?: return false
        if (abs(x - y) > maxOf(x, y) / 100) return false
        if (a.gmina == b.gmina && village(a).isNotEmpty() && village(a) == village(b)) return true
        val p = if (a.lat != null) a.point() else null
        val q = if (b.lat != null) b.point() else null
        return p != null && q != null && Geo.km(p, q) < 2.0
    }

    fun merge(old: State, crawl: Crawl, now: Long, today: String): State {
        val oldByMember = HashMap<String, Tracked>()
        for (t in old.items) for (m in t.listing.memberIds) oldByMember.putIfAbsent(m, t)
        val used = HashSet<Tracked>()
        val fresh = combine(crawl.listings).filter { it.auctionDate == null || it.auctionDate >= today }.map { l ->
            val before = l.memberIds.mapNotNull { oldByMember[it] }.firstOrNull { it !in used }
            if (before == null) return@map Tracked(l, firstSeen = now, lastSeen = now)
            used += before
            val changed = before.listing.price != null && l.price != null && before.listing.price != l.price
            before.copy(
                listing = l, lastSeen = now, gone = false,
                previousPrice = if (changed) before.listing.price else before.previousPrice,
            )
        }
        val seen = fresh.flatMapTo(HashSet()) { it.listing.memberIds }
        val kept = old.items.filter { it !in used && it.listing.memberIds.none(seen::contains) }.mapNotNull { t ->
            val over = t.listing.auctionDate != null && t.listing.auctionDate < today
            when {
                !over && !t.gone && t.listing.sourceKey in crawl.failed && now - t.lastSeen <= KEEP_WHEN_FAILED -> t
                t.favorite -> t.copy(gone = true)
                else -> null
            }
        }
        return State(fresh + kept, if (crawl.succeeded.isEmpty()) old.lastSuccess else now, crawl.failed)
    }
}

data class Filters(
    val maxPrice: Int? = 30_000,
    val minArea: Int = 0,
    val maxKm: Int = 40,
    val hideRod: Boolean = true,
)

object Show {
    fun matches(t: Tracked, f: Filters): Boolean {
        val l = t.listing
        if (l.kind == Kind.KOWR || t.gone) return false
        val price = l.price ?: return false
        if (f.maxPrice != null && price > f.maxPrice) return false
        if (f.hideRod && l.kind == Kind.ROD) return false
        if (f.minArea > 0 && (l.areaM2 ?: 0) < f.minArea) return false
        return near(l, f.maxKm)
    }

    fun near(l: Listing, maxKm: Int): Boolean = l.point()?.let { Geo.nearest(it).second <= maxKm } ?: false

    /** Najtańsze na górze, ale podejrzanie tanie na końcu. */
    fun offers(s: State, f: Filters): List<Tracked> =
        s.items.filter { matches(it, f) }.sortedWith(compareBy({ suspicious(it.listing) }, { it.listing.price }))

    fun favorites(s: State): List<Tracked> = s.items.filter { it.favorite }.sortedWith(compareBy({ it.gone }, { it.listing.price }))

    fun auctions(s: State, f: Filters): List<Tracked> =
        s.items.filter { it.listing.kind == Kind.KOWR && !it.gone && near(it.listing, f.maxKm) }
            .sortedBy { it.listing.auctionDate + it.listing.auctionInfo }

    /** Oferty, które właśnie zaczęły pasować do filtrów: nowe albo potaniałe. */
    fun news(before: State, after: State, f: Filters): List<Tracked> {
        fun shown(s: State) = offers(s, f).filterNot { suspicious(it.listing) } + auctions(s, f)
        val known = shown(before).flatMapTo(HashSet()) { it.listing.memberIds }
        return shown(after).filter { t -> t.listing.memberIds.none(known::contains) }
    }

    fun suspicious(l: Listing): Boolean = l.pricePerM2?.let { it < 3.0 } ?: false

    fun warning(l: Listing): String? = when {
        l.kind == Kind.KOWR && l.auctionInfo?.contains("ograniczony") == true &&
            "nieograniczony" !in l.auctionInfo -> "Przetarg ograniczony: zwykle tylko dla rolników z okolicy."
        l.kind == Kind.KOWR -> "Cenę i wadium sprawdź w ogłoszeniu KOWR."
        suspicious(l) -> "Podejrzanie tanio. To może być dzierżawa, udział albo błąd w ogłoszeniu."
        l.kind == Kind.ROD -> "Ogródek ROD: kupujesz prawo do działki, nie własność ziemi."
        (l.kind == Kind.ROLNA || l.kind == Kind.LESNA || l.kind == Kind.REKREACYJNA) && (l.areaM2 ?: Int.MAX_VALUE) < 3000 ->
            "Zapytaj, czy działka ma własny numer i księgę wieczystą, czy to tylko udział."
        else -> null
    }
}
