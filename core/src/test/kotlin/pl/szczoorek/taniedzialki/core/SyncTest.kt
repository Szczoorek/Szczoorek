package pl.szczoorek.taniedzialki.core

import java.io.IOException
import kotlin.test.*

class SyncTest {
    private val today = "2026-12-29"
    private fun l(id: String, price: Int? = 10_000, area: Int? = 1000, src: String = "a", portal: String = "Adresowo",
                  place: String = "Gąskowo", kind: Kind = Kind.ROLNA, lat: Double? = 54.13, lon: Double? = 15.73, date: String? = null) =
        Listing(id, src, portal, "t", place, "dygowo", kind, area, price, "https://x/$id", lat = lat, lon = lon, auctionDate = date)
    private fun crawl(vararg x: Listing, failed: Set<String> = emptySet()) = Crawl(x.toList(), failed, setOf("a"))

    @Test fun `znikniete ogloszenie wypada, ulubione zostaje oznaczone`() {
        val s1 = Sync.merge(State(), crawl(l("1"), l("2", price = 9_000)), 1000, today)
        val fav = s1.copy(items = s1.items.map { if (it.listing.id == "2") it.copy(favorite = true) else it })
        val s2 = Sync.merge(fav, crawl(l("3", price = 5)), 2000, today)
        assertEquals(setOf("3" to false, "2" to true), s2.items.map { it.listing.id to it.gone }.toSet())
        assertFalse(Show.offers(s2, Filters()).any { it.listing.id == "2" })
        val s3 = Sync.merge(s2, crawl(l("2", price = 8_000)), 3000, today).items.single()
        assertEquals(listOf(true, false, 1000L, 9_000), listOf(s3.favorite, s3.gone, s3.firstSeen, s3.previousPrice))
    }

    @Test fun `blad strony nie kasuje jej ofert, ale najwyzej przez trzy dni`() {
        val s1 = Sync.merge(State(), crawl(l("1", src = "b")), 0, today)
        val failed = Crawl(emptyList(), setOf("b"), emptySet())
        assertEquals(1, Sync.merge(s1, failed, Sync.DAY, today).items.size)
        assertEquals(0L, Sync.merge(s1, failed, Sync.DAY, today).lastSuccess)
        assertEquals(0, Sync.merge(s1, failed, 4 * Sync.DAY, today).items.size)
    }

    @Test fun `to samo ogloszenie z dwoch portali to jeden wpis`() {
        val c = Sync.combine(listOf(
            l("olx:1", portal = "OLX", area = 1004), l("adr:1", lat = null, lon = null),
            l("mzn:1", portal = "Morizon", price = 11_000), l("olx:9", portal = "OLX", place = "Inna", lat = 54.4),
        ))
        assertEquals(3, c.size)
        val main = c.first { it.id == "adr:1" }
        assertEquals(setOf("adr:1", "olx:1"), main.memberIds)
        assertEquals(54.13, main.lat)
    }

    @Test fun `ulubione przetrwa zmiane glownego portalu`() {
        val s1 = Sync.merge(State(), crawl(l("olx:1", portal = "OLX")), 1, today)
        val fav = s1.copy(items = s1.items.map { it.copy(favorite = true) })
        val t = Sync.merge(fav, crawl(l("olx:1", portal = "OLX"), l("adr:1")), 2, today).items.single()
        assertTrue(t.favorite && !t.gone && t.firstSeen == 1L && t.listing.id == "adr:1")
    }

    @Test fun `filtry i kolejnosc`() {
        val s = Sync.merge(State(), crawl(
            l("drogie", price = 31_000), l("rod", price = 5_000, kind = Kind.ROD), l("tanie", price = 12_000),
            l("srednie", price = 20_000), l("dziwne", price = 1_000), l("daleko", price = 7_000, lat = 53.0, place = "X"),
        ), 1, today)
        assertEquals(listOf("tanie", "srednie", "dziwne"), Show.offers(s, Filters()).map { it.listing.id })
        assertEquals(listOf("rod", "tanie", "dziwne"), Show.offers(s, Filters(maxPrice = 15_000, hideRod = false)).map { it.listing.id })
    }

    @Test fun `minione przetargi znikaja`() {
        val s = Sync.merge(State(), crawl(
            l("k1", price = null, kind = Kind.KOWR, date = "2026-12-28"), l("k2", price = null, kind = Kind.KOWR, date = "2026-12-29"),
        ), 1, today)
        assertEquals(listOf("k2"), Show.auctions(s, Filters()).map { it.listing.id })
    }

    @Test fun `powiadomienie tylko o nowych i swiezo potanialych`() {
        val s1 = Sync.merge(State(), crawl(l("1"), l("2", price = 40_000)), 1, today)
        val s2 = Sync.merge(s1, crawl(l("1"), l("2", price = 25_000), l("3", price = 11_000, place = "Y", lat = 54.2), l("4", price = 90_000)), 2, today)
        assertEquals(setOf("2", "3"), Show.news(s1, s2, Filters()).map { it.listing.id }.toSet())
    }

    @Test fun `zapis i odczyt`() {
        val s = Sync.merge(State(), crawl(l("1"), l("k", price = null, area = null, kind = Kind.KOWR, date = "2027-01-01"), failed = setOf("z")), 5, today)
        assertEquals(s, StateJson.read(StateJson.write(s)))
    }

    @Test fun `awaria jednej strony nie przerywa reszty`() {
        val c = Crawler({ throw IOException("brak sieci") }, pauseMs = 0)
        val r = c.run()
        assertEquals(c.sourceCount, r.failed.size)
        assertTrue(r.listings.isEmpty() && r.succeeded.isEmpty())
    }
}
