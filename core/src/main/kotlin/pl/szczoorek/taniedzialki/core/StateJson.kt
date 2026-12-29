package pl.szczoorek.taniedzialki.core

import org.json.JSONArray
import org.json.JSONObject

object StateJson {
    fun write(s: State): String = JSONObject()
        .put("version", 1)
        .put("lastSuccess", s.lastSuccess)
        .put("failed", JSONArray(s.failedSources.toList()))
        .put("items", JSONArray(s.items.map(::item)))
        .toString()

    fun read(text: String): State {
        val o = JSONObject(text)
        val items = o.getJSONArray("items")
        return State(
            (0 until items.length()).map { item(items.getJSONObject(it)) },
            o.getLong("lastSuccess"), strings(o.getJSONArray("failed")).toSet(),
        )
    }

    private fun item(t: Tracked) = t.listing.let { l ->
        JSONObject()
            .put("id", l.id).put("src", l.sourceKey).put("portal", l.portal).put("title", l.title)
            .put("place", l.place).putOpt("gmina", l.gmina).put("kind", l.kind.name)
            .putOpt("area", l.areaM2).putOpt("price", l.price).put("url", l.url).put("desc", l.description)
            .putOpt("lat", l.lat).putOpt("lon", l.lon)
            .putOpt("date", l.auctionDate).putOpt("info", l.auctionInfo)
            .put("ids", JSONArray(l.memberIds.toList()))
            .put("first", t.firstSeen).put("last", t.lastSeen).putOpt("prev", t.previousPrice)
            .put("fav", t.favorite).put("gone", t.gone)
    }

    private fun item(o: JSONObject) = Tracked(
        Listing(
            id = o.getString("id"), sourceKey = o.getString("src"), portal = o.getString("portal"),
            title = o.getString("title"), place = o.getString("place"), gmina = o.str("gmina"),
            kind = Kind.entries.firstOrNull { it.name == o.getString("kind") } ?: Kind.INNA,
            areaM2 = o.int("area"), price = o.int("price"), url = o.getString("url"),
            description = o.getString("desc"), lat = o.dbl("lat"), lon = o.dbl("lon"),
            auctionDate = o.str("date"), auctionInfo = o.str("info"),
            memberIds = strings(o.getJSONArray("ids")).toSet(),
        ),
        firstSeen = o.getLong("first"), lastSeen = o.getLong("last"), previousPrice = o.int("prev"),
        favorite = o.getBoolean("fav"), gone = o.getBoolean("gone"),
    )

    private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }
    private fun JSONObject.str(k: String) = if (has(k)) getString(k) else null
    private fun JSONObject.int(k: String) = if (has(k)) getInt(k) else null
    private fun JSONObject.dbl(k: String) = if (has(k)) getDouble(k) else null
}
