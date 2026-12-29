package pl.szczoorek.taniedzialki.core

import kotlin.test.*

class ParsersTest {
    private fun card(id: Int, slug: String, price: String, area: String, unit: String, place: String, desc: String) = """
        <div data-offer-card data-id="$id">
          <p><span class="font-bold">$price</span> <span>zł</span></p>
          <p><span class="font-bold">$area</span> <span>$unit</span></p>
          <p><span data-badge></span></p>
          <a href="/o/$slug"><span class="absolute"></span>
            <span class="line-clamp-1">$place</span><span class="line-clamp-1">&nbsp;</span></a>
          <p class="mb-3 line-clamp-4">$desc</p>
        </div>"""

    @Test fun `adresowo - cena, powierzchnia, rodzaj i gmina`() {
        val html = card(7, "dzialka-rolna-darlowo-zakrzewo-500-m2-s9", "11&nbsp;500", "500", "m²", "Zakrzewo", "Pełna własność") +
            card(8, "dzialka-rolno-budowlana-ustronie-morskie-rusowo-1-ha-x", "320&nbsp;000", "1,44", "ha", "Rusowo", "")
        val (a, b) = Adresowo.parse(html, "k")
        assertEquals(listOf("adr:7", 11500, 500, Kind.ROLNA, "darlowo", "Zakrzewo"), listOf(a.id, a.price, a.areaM2, a.kind, a.gmina, a.place))
        assertEquals("https://adresowo.pl/o/dzialka-rolna-darlowo-zakrzewo-500-m2-s9", a.url)
        assertEquals(listOf(14400, Kind.ROLNO_BUDOWLANA, "ustronie-morskie"), listOf(b.areaM2, b.kind, b.gmina))
    }

    @Test fun `ROD rozpoznany takze po opisie, dzierzawa pominieta`() {
        val html = card(1, "dzialka-rod-koszalin-350-m2-a", "14000", "350", "m²", "Jamno", "") +
            card(2, "dzialka-rekreacyjna-swidwin-500-m2-b", "6500", "500", "m²", "Świdwin", "Ogródki działkowe \"Jedność\"") +
            card(3, "dzialka-inwestycyjna-kolobrzeg-sarbia-1-ha-c", "14500", "1,6", "ha", "Sarbia", "Za 14 500 zł wydzierżawię działki") +
            card(4, "dzialka-rolna-rabino-batyn-2-200-m2-d", "20000", "2200", "m²", "Batyń", "Na sprzedaż lub dzierżawę")
        assertEquals(listOf("adr:1" to Kind.ROD, "adr:2" to Kind.ROD, "adr:4" to Kind.ROLNA), Adresowo.parse(html, "k").map { it.id to it.kind })
    }

    @Test fun `strona bez ogloszen to blad, a nie pusta lista`() {
        assertFailsWith<UnexpectedPage> { Adresowo.parse("<html>blokada</html>", "k") }
        assertFailsWith<UnexpectedPage> { CenaDzialki.parse("<html></html>", "dygowo", "k") }
        assertFailsWith<UnexpectedPage> { Kowr.parse("<html></html>", "k") }
    }

    private fun row(id: String, title: String, place: String, area: String, price: String, portal: String, href: String) =
        """<table><tr id="of-$id"><td data-l="Oferta">$title<br><span class="muted">$place</span></td>
        <td data-l="Powierzchnia">$area m²</td><td data-l="Cena"><span>$price</span></td>
        <td data-l="Portal"><span class="pill">$portal</span></td><td><a href="$href">mapa</a></td></tr></table>"""

    @Test fun `cenadzialki - polozenie, obnizka i odtworzony adres`() {
        val geo = "/wyszukiwarka-dzialek/?tab=sale&amp;gmina=321303&amp;c=16.47031,54.44763&amp;z=17"
        val l = CenaDzialki.parse(row("1001068293535", "Działka rolna", "Zachodniopomorskie, Zakrzewo", "1 500", "70 000 zł</span> ↓ 18 % <s>85 000 zł</s><span>", "olx", geo), "darlowo", "k").single()
        assertEquals(listOf("olx:1068293535", 70000, 1500, "Zakrzewo", 54.44763, 16.47031), listOf(l.id, l.price, l.areaM2, l.place, l.lat, l.lon))
        assertTrue(l.url.endsWith("-CID3-ID1airVT.html"), l.url)
        val m = CenaDzialki.parse(row("4002047606504", "Działka", "Świelubie", "2 787", "70 000 zł", "morizon", geo), "dygowo", "k").single()
        assertEquals("https://www.morizon.pl/oferta/dzialka-mzn2047606504", m.url)
        val o = CenaDzialki.parse(row("1002047606504", "Działka", "Lipie, Rąbino", "900", "9 000 zł", "olx", "/?ogl=https%3A//www.olx.pl/d/oferta/x-CID3-IDabc.html&amp;z=1"), "rabino", "k").single()
        assertEquals("https://www.olx.pl/d/oferta/x-CID3-IDabc.html", o.url)
    }

    @Test fun `numery Otodom zgodne z prawdziwymi adresami`() {
        assertEquals(listOf("4w0h2", "4tnFd", "2SAa1"), listOf(66494568L, 66107823L, 42561389L).map(CenaDzialki::code))
    }

    @Test fun `kowr - tylko sprzedaz, z data z naglowka`() {
        fun tr(vararg c: String) = c.joinToString("", "<tr>", "</tr>") { "<td>$it</td>" }
        val html = "<table><tr><th>Godz.</th><th>Obręb</th><th>Rodzaj</th></tr><tr><th colspan=8>7.01.2027: 2 przetargi</th></tr>" +
            tr("13:00", "koszaliński", "Polanów", "Komorowo", "sprzedaż", "ustny, nieograniczony", "0,2894 ha", "<a href='/oferta/abc'>oferta</a>") +
            tr("14:00", "koszaliński", "Polanów", "Krytno", "dzierżawa", "ustny, ograniczony", "16,0259 ha", "") + "</table>"
        val l = Kowr.parse(html, "kowr").single()
        assertEquals(listOf("kowr:abc", "2027-01-07", 2894, "polanow", "https://parselo.pl/oferta/abc"), listOf(l.id, l.auctionDate, l.areaM2, l.gmina, l.url))
    }
}
