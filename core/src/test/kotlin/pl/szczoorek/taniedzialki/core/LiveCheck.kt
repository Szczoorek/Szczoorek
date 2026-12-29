package pl.szczoorek.taniedzialki.core

import java.time.LocalDate

/** Pobiera prawdziwe strony i wypisuje, co pokazałaby aplikacja. */
fun main() {
    val start = System.currentTimeMillis()
    val crawl = Crawler(HttpFetcher(), pauseMs = 300, onError = { k, e -> println("BŁĄD $k: $e") }).run()
    val state = Sync.merge(State(), crawl, start, LocalDate.now().toString())
    println("ogłoszeń: ${crawl.listings.size}, po złączeniu: ${state.items.size}, źródła OK: ${crawl.succeeded.size}, błędy: ${crawl.failed}, ${(System.currentTimeMillis() - start) / 1000} s")
    println("bez położenia: ${state.items.count { it.listing.point() == null }}, bez ceny: ${state.items.count { it.listing.price == null && it.listing.kind != Kind.KOWR }}")
    val back = StateJson.read(StateJson.write(state))
    check(back == state) { "zapis i odczyt dają inny wynik" }
    fun show(t: Tracked) = t.listing.run {
        println("$price zł | $areaM2 m² | ${kind.label} | $place | ${point()?.let { Geo.nearest(it) }?.let { "%.0f km od %s".format(it.second, it.first) }} | $portal x${memberIds.size} | $url | ${Show.warning(this) ?: ""}")
    }
    println("--- do 30 tys., 40 km, bez ROD"); Show.offers(state, Filters()).forEach(::show)
    println("--- do 50 tys. (liczba): ${Show.offers(state, Filters(maxPrice = 50_000)).size}"); Show.offers(state, Filters(maxPrice = 50_000)).takeLast(12).forEach(::show)
    println("--- KOWR"); Show.auctions(state, Filters()).forEach { println("${it.listing.auctionDate} ${it.listing.auctionInfo}"); show(it) }
}
