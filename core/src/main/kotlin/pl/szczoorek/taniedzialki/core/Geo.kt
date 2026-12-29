package pl.szczoorek.taniedzialki.core

import java.text.Normalizer
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

data class Point(val lat: Double, val lon: Double)

object Geo {
    val targets = linkedMapOf(
        "Kołobrzegu" to Point(54.176, 15.583),
        "Koszalina" to Point(54.194, 16.172),
        "Dygowa" to Point(54.130, 15.727),
    )

    /** Przybliżone środki gmin; używane tylko, gdy ogłoszenie nie ma własnego położenia. */
    val gminy = linkedMapOf(
        "kolobrzeg" to Point(54.176, 15.583),
        "dygowo" to Point(54.130, 15.727),
        "goscino" to Point(54.053, 15.650),
        "siemysl" to Point(54.025, 15.535),
        "ryman" to Point(53.950, 15.530),
        "ustronie-morskie" to Point(54.215, 15.755),
        "karlino" to Point(54.035, 15.876),
        "bedzino" to Point(54.207, 15.990),
        "biesiekierz" to Point(54.134, 16.050),
        "swieszyno" to Point(54.126, 16.190),
        "sianow" to Point(54.226, 16.291),
        "manowo" to Point(54.127, 16.300),
        "koszalin" to Point(54.194, 16.172),
        "mielno" to Point(54.260, 16.062),
        "bialogard" to Point(54.007, 15.987),
        "tychowo" to Point(53.929, 16.259),
        "polanow" to Point(54.119, 16.687),
        "bobolice" to Point(53.956, 16.589),
        "darlowo" to Point(54.420, 16.410),
        "malechowo" to Point(54.305, 16.510),
        "rabino" to Point(53.860, 15.960),
        "slawoborze" to Point(53.890, 15.700),
    )

    fun km(a: Point, b: Point): Double {
        val r = Math.PI / 180
        val h = sin((b.lat - a.lat) * r / 2).pow(2) +
            cos(a.lat * r) * cos(b.lat * r) * sin((b.lon - a.lon) * r / 2).pow(2)
        return 2 * 6371.0 * asin(sqrt(h))
    }

    /** Najbliższe z trzech miast (w dopełniaczu) i odległość w linii prostej. */
    fun nearest(p: Point): Pair<String, Double> =
        targets.map { it.key to km(p, it.value) }.minBy { it.second }

    fun slug(s: String): String =
        Normalizer.normalize(s.lowercase().replace('ł', 'l'), Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "")
            .replace(Regex("[^a-z0-9]+"), "-")
            .trim('-')
}

fun Listing.point(): Point? = if (lat != null && lon != null) Point(lat, lon) else gmina?.let { Geo.gminy[it] }
