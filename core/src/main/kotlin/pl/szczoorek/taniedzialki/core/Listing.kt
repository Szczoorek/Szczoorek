package pl.szczoorek.taniedzialki.core

enum class Kind(val label: String) {
    ROD("ROD (ogródek działkowy)"),
    BUDOWLANA("budowlana"),
    ROLNO_BUDOWLANA("rolno-budowlana"),
    ROLNA("rolna"),
    REKREACYJNA("rekreacyjna"),
    SIEDLISKOWA("siedliskowa"),
    LESNA("leśna"),
    INNA("rodzaj nieznany"),
    KOWR("przetarg KOWR"),
}

data class Listing(
    /** Numer z portalu, np. "adr:4406158" albo "olx:1068293535". */
    val id: String,
    /** Strona, z której pochodzi wpis. Gdy jej pobranie się nie uda, stare wpisy zostają. */
    val sourceKey: String,
    val portal: String,
    val title: String,
    val place: String,
    val gmina: String?,
    val kind: Kind,
    val areaM2: Int?,
    val price: Int?,
    val url: String,
    val description: String = "",
    val lat: Double? = null,
    val lon: Double? = null,
    /** Termin przetargu (RRRR-MM-DD) i jego rodzaj; tylko dla KOWR. */
    val auctionDate: String? = null,
    val auctionInfo: String? = null,
    /** Numery wszystkich ogłoszeń złączonych w ten wpis (razem z [id]). */
    val memberIds: Set<String> = setOf(id),
) {
    val pricePerM2: Double?
        get() = if (price != null && areaM2 != null && areaM2 > 0) price.toDouble() / areaM2 else null
}

/** Ogłoszenie z historią, przechowywane w telefonie. */
data class Tracked(
    val listing: Listing,
    val firstSeen: Long,
    val lastSeen: Long,
    val previousPrice: Int? = null,
    val favorite: Boolean = false,
    /** Ulubione, którego nie ma już na liście: prawdopodobnie sprzedane albo wycofane. */
    val gone: Boolean = false,
)

data class State(
    val items: List<Tracked> = emptyList(),
    val lastSuccess: Long = 0,
    val failedSources: Set<String> = emptySet(),
)
