package pl.szczoorek.taniedzialki.core

import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import java.net.URLDecoder
import kotlin.math.roundToInt

/** Strona została pobrana, ale nie wygląda tak, jak powinna (zmieniony układ albo blokada). */
class UnexpectedPage(message: String) : Exception(message)

internal fun digits(s: String): Int? = s.filter { it.isDigit() }.toIntOrNull()

private fun decimal(s: String): Double? =
    s.replace(Regex("[\\s\\u00a0]"), "").replace(',', '.').toDoubleOrNull()

internal object Classify {
    private val rodCode = Regex("\\bROD\\b")
    private val rodWords = Regex(
        "ogr[oó]d\\w* dzia[lł]kow|rodzinn\\w+ ogr[oó]d\\w* dzia[lł]k", RegexOption.IGNORE_CASE,
    )
    private val lease = Regex(
        "wydzier[zż]awi[eęa]|\\bdo wydzier[zż]awienia|\\bdo wynaj[eę]cia|\\bna wynajem|\\bwynajm[eę]",
        RegexOption.IGNORE_CASE,
    )

    fun isRod(text: String) = rodCode.containsMatchIn(text) || rodWords.containsMatchIn(text)
    fun isLease(text: String) = lease.containsMatchIn(text)

    fun fromTitle(text: String): Kind {
        val s = Geo.slug(text)
        return when {
            isRod(text) -> Kind.ROD
            "rolno-budowlan" in s -> Kind.ROLNO_BUDOWLANA
            "siedlisk" in s -> Kind.SIEDLISKOWA
            "budowlan" in s || "warunkami-zabudowy" in s -> Kind.BUDOWLANA
            "rekreac" in s -> Kind.REKREACYJNA
            "roln" in s -> Kind.ROLNA
            "lesn" in s -> Kind.LESNA
            else -> Kind.INNA
        }
    }
}

object Adresowo {
    const val BASE = "https://adresowo.pl"
    private val kinds = linkedMapOf(
        "rolno-budowlana" to Kind.ROLNO_BUDOWLANA, "rod" to Kind.ROD, "budowlana" to Kind.BUDOWLANA,
        "rolna" to Kind.ROLNA, "rekreacyjna" to Kind.REKREACYJNA, "siedliskowa" to Kind.SIEDLISKOWA,
        "lesna" to Kind.LESNA, "inwestycyjna" to Kind.INNA,
    )

    fun parse(html: String, sourceKey: String): List<Listing> {
        val cards = Jsoup.parse(html, BASE).select("[data-offer-card]")
        if (cards.isEmpty()) throw UnexpectedPage("brak ogłoszeń na stronie Adresowo")
        return cards.mapNotNull { card(it, sourceKey) }
    }

    fun nextPage(html: String, path: String, page: Int): String? {
        val next = "/dzialki/$path/_l${page + 1}"
        return if (Jsoup.parse(html).select("a[href=$next]").isNotEmpty()) next else null
    }

    private fun card(c: Element, sourceKey: String): Listing? {
        val a = c.selectFirst("a[href^=/o/]") ?: return null
        val slug = a.attr("href").removePrefix("/o/").removePrefix("dzialka-")
        var price: Int? = null
        var area: Int? = null
        for (p in c.select("p:has(> span.font-bold)")) {
            val (value, unit) = p.select("> span").map { it.text().trim() }.let {
                if (it.size < 2) return@let null else it[0] to it[1]
            } ?: continue
            when (unit) {
                "zł" -> price = digits(value)
                "m²" -> area = digits(value)
                "ha" -> area = decimal(value)?.let { (it * 10_000).roundToInt() }
            }
        }
        val names = a.select("> span.line-clamp-1").map { it.text().replace('\u00a0', ' ').trim() }
        val place = names.filter { it.isNotEmpty() }.joinToString(", ")
        val description = c.selectFirst("p.line-clamp-4")?.text().orEmpty()
        if (Classify.isLease(description)) return null
        val typed = kinds.entries.firstOrNull { slug.startsWith(it.key + "-") }
        val rest = typed?.let { slug.removePrefix(it.key + "-") } ?: slug
        val kind = if (Classify.isRod(description)) Kind.ROD else typed?.value ?: Kind.INNA
        val id = "adr:" + c.attr("data-id")
        return Listing(
            id = id, sourceKey = sourceKey, portal = "Adresowo",
            title = if (kind == Kind.INNA) "Działka" else "Działka " + kind.label,
            place = place,
            gmina = Geo.gminy.keys.filter { rest == it || rest.startsWith("$it-") }.maxByOrNull { it.length },
            kind = kind, areaM2 = area, price = price, url = a.absUrl("href"), description = description,
        )
    }
}

/** CenaDziałki zbiera ogłoszenia z OLX, Otodom, Morizona i nieruchomosci-online. */
object CenaDzialki {
    const val BASE = "https://cenadzialki.pl/dzialki-na-sprzedaz/zachodniopomorskie/"
    private const val PREFIX = 1_000_000_000_000L
    private val coords = Regex("[?&]c=([\\d.]+),([\\d.]+)")
    private val original = Regex("[?&]ogl=([^&]+)")

    fun parse(html: String, gmina: String, sourceKey: String): List<Listing> {
        val rows = Jsoup.parse(html).select("tr[id^=of-]")
        if (rows.isEmpty()) throw UnexpectedPage("brak ogłoszeń na stronie CenaDziałki")
        return rows.mapNotNull { row(it, gmina, sourceKey) }
    }

    private fun row(r: Element, gmina: String, sourceKey: String): Listing? {
        val number = r.id().removePrefix("of-").toLongOrNull() ?: return null
        val cell = r.selectFirst("td[data-l=Oferta]") ?: return null
        val rawPlace = cell.selectFirst("span.muted")?.text().orEmpty()
        val title = cell.ownText().trim()
        if (Classify.isLease(title)) return null
        val links = r.select("a[href]").map { it.attr("href") }
        val at = links.firstNotNullOfOrNull { coords.find(it) }
        val adUrl = links.firstNotNullOfOrNull { original.find(it) }
            ?.let { URLDecoder.decode(it.groupValues[1], "UTF-8") }
            ?.takeIf { it.startsWith("https://") }
        val n = if (number >= PREFIX) number % PREFIX else number
        val portal = r.selectFirst("td[data-l=Portal] .pill")?.text().orEmpty()
        val slug = Geo.slug(title).take(80).trim('-').ifEmpty { "dzialka" }
        val (id, name, link) = when (portal) {
            "adresowo" -> Triple("adr:$n", "Adresowo", adUrl)
            "olx" -> Triple("olx:$n", "OLX", adUrl ?: "https://www.olx.pl/d/oferta/$slug-CID3-ID${code(n)}.html")
            "otodom" -> Triple("oto:$n", "Otodom", adUrl ?: "https://www.otodom.pl/pl/oferta/$slug-ID${code(n)}")
            "morizon" -> Triple("mzn:$n", "Morizon", adUrl ?: "https://www.morizon.pl/oferta/dzialka-mzn$n")
            else -> Triple("$portal:$n", if (portal == "nol") "Nieruchomosci-online" else portal, adUrl)
        }
        return Listing(
            id = id, sourceKey = sourceKey, portal = name, title = title,
            place = cleanPlace(rawPlace), gmina = gmina, kind = Classify.fromTitle(title),
            areaM2 = digits(r.selectFirst("td[data-l=Powierzchnia]")?.text().orEmpty().substringBefore("m²")),
            // Przy obniżce w komórce są dwie ceny; aktualna jest pierwsza.
            price = digits(r.selectFirst("td[data-l=Cena]")?.text().orEmpty().substringBefore("zł")),
            url = link ?: "$BASE$gmina#${r.id()}",
            lat = at?.groupValues?.get(2)?.toDoubleOrNull(), lon = at?.groupValues?.get(1)?.toDoubleOrNull(),
        )
    }

    /** "Zachodniopomorskie, Zakrzewo" → "Zakrzewo"; "Gąskowo, Dygowo, kołobrzeski, …" → "Gąskowo". */
    private fun cleanPlace(s: String): String {
        val parts = s.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        return parts.firstOrNull { !it.equals("zachodniopomorskie", ignoreCase = true) }.orEmpty()
    }

    /** OLX i Otodom zapisują numer w adresie w systemie 62 z zamienionymi literami v/w. */
    internal fun code(n: Long): String {
        val alphabet = "0123456789abcdefghijklmnopqrstuwvxyzABCDEFGHIJKLMNOPQRSTUWVXYZ"
        var x = n
        val sb = StringBuilder()
        do { sb.append(alphabet[(x % 62).toInt()]); x /= 62 } while (x > 0)
        return sb.reverse().toString()
    }
}

/** Terminy przetargów z harmonogramu KOWR Koszalin, odczytane z serwisu Parselo. */
object Kowr {
    const val URL = "https://parselo.pl/przetargi-kowr/koszalin"
    private val day = Regex("(\\d{1,2})\\.(\\d{2})\\.(\\d{4})")

    fun parse(html: String, sourceKey: String): List<Listing> {
        val doc = Jsoup.parse(html, URL)
        val table = doc.select("table").firstOrNull { t ->
            t.select("th").any { it.text() == "Obręb" } && t.select("th").any { it.text() == "Rodzaj" }
        } ?: if ("Harmonogram przetargów KOWR" in doc.text() && "nie wymienia" in doc.text()) return emptyList()
        else throw UnexpectedPage("brak tabeli przetargów KOWR")
        val out = mutableListOf<Listing>()
        var date: String? = null
        for (tr in table.select("tr")) {
            val td = tr.select("> td").map { it.text().trim() }
            if (td.size < 7) {
                day.find(tr.text())?.let { m ->
                    val (d, mo, y) = m.destructured
                    date = "$y-$mo-${d.padStart(2, '0')}"
                }
                continue
            }
            val on = date ?: continue
            if (td[4] != "sprzedaż") continue
            val link = tr.selectFirst("a[href^=/oferta/]")?.absUrl("href")
            val area = decimal(td[6].substringBefore("ha"))?.let { (it * 10_000).roundToInt() }
            out += Listing(
                id = "kowr:" + (link?.substringAfterLast('/') ?: "$on-${td[0]}-${Geo.slug(td[2] + td[3])}"),
                sourceKey = sourceKey, portal = "KOWR", title = "Przetarg KOWR: ${td[3]}",
                place = "${td[3]}, gm. ${td[2]}", gmina = Geo.slug(td[2]).takeIf { it in Geo.gminy },
                kind = Kind.KOWR, areaM2 = area, price = null, url = link ?: URL,
                auctionDate = on, auctionInfo = "godz. ${td[0]}, ${td[5]}",
            )
        }
        return out
    }
}
