package pl.szczoorek.taniedzialki

import pl.szczoorek.taniedzialki.core.Geo
import pl.szczoorek.taniedzialki.core.Listing
import pl.szczoorek.taniedzialki.core.point
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

object Format {
    private val symbols = DecimalFormatSymbols(Locale("pl")).apply { groupingSeparator = '\u00a0'; decimalSeparator = ',' }
    private val whole = DecimalFormat("#,##0", symbols)
    private val fraction = DecimalFormat("#,##0.##", symbols)

    fun price(p: Int?) = if (p == null) "cena w ogłoszeniu" else whole.format(p) + "\u00a0zł"

    fun area(a: Int?) = when {
        a == null -> "powierzchnia nieznana"
        a >= 10_000 -> fraction.format(a / 10_000.0) + "\u00a0ha"
        else -> whole.format(a) + "\u00a0m²"
    }

    fun size(l: Listing): String {
        val per = l.pricePerM2 ?: return area(l.areaM2)
        return area(l.areaM2) + " · " + (if (per < 10) DecimalFormat("0.0", symbols).format(per) else whole.format(per)) + "\u00a0zł/m²"
    }

    fun distance(l: Listing): String {
        val p = l.point() ?: return ""
        val (city, km) = Geo.nearest(p)
        val approx = if (l.lat == null) "ok. " else ""
        return if (km < 1.5) "tuż koło $city" else "$approx${km.roundToInt()} km od $city"
    }

    fun day(iso: String): String = LocalDate.parse(iso).format(DateTimeFormatter.ofPattern("d.MM.yyyy"))

    fun moment(ms: Long): String {
        val t = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())
        val clock = t.format(DateTimeFormatter.ofPattern("HH:mm"))
        return when (t.toLocalDate()) {
            LocalDate.now() -> "dziś $clock"
            LocalDate.now().minusDays(1) -> "wczoraj $clock"
            else -> t.format(DateTimeFormatter.ofPattern("d.MM, HH:mm"))
        }
    }
}
