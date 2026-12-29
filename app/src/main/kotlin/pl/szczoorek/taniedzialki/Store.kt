package pl.szczoorek.taniedzialki

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import pl.szczoorek.taniedzialki.core.Filters
import pl.szczoorek.taniedzialki.core.State
import pl.szczoorek.taniedzialki.core.StateJson
import java.io.File

/** Lista ofert w pliku i ustawienia filtrów. Każda zmiana listy przechodzi przez [update]. */
class Store(context: Context) {
    private val app = context.applicationContext
    private val file = AtomicFile(File(app.filesDir, "oferty.json"))
    private val prefs = app.getSharedPreferences("filtry", Context.MODE_PRIVATE)

    fun load(): State = synchronized(lock) {
        if (!file.baseFile.exists()) return State()
        try {
            StateJson.read(file.readFully().toString(Charsets.UTF_8))
        } catch (e: Exception) {
            Log.e("Store", "Nie da się odczytać zapisanych ofert", e)
            State()
        }
    }

    fun update(change: (State) -> State): State = synchronized(lock) {
        val next = change(load())
        val out = file.startWrite()
        try {
            out.write(StateJson.write(next).toByteArray(Charsets.UTF_8))
            file.finishWrite(out)
        } catch (e: Exception) {
            file.failWrite(out)
            throw e
        }
        next
    }

    var filters: Filters
        get() {
            val d = Filters()
            val price = prefs.getInt("maxPrice", d.maxPrice ?: 0)
            return Filters(
                maxPrice = price.takeIf { it > 0 },
                minArea = prefs.getInt("minArea", d.minArea),
                maxKm = prefs.getInt("maxKm", d.maxKm),
                hideRod = prefs.getBoolean("hideRod", d.hideRod),
            )
        }
        set(f) = prefs.edit()
            .putInt("maxPrice", f.maxPrice ?: 0).putInt("minArea", f.minArea)
            .putInt("maxKm", f.maxKm).putBoolean("hideRod", f.hideRod).apply()

    /** Czas pierwszego udanego pobrania; wtedy wszystko jest nowe, więc nic nie oznaczamy. */
    var firstSync: Long
        get() = prefs.getLong("firstSync", 0)
        set(v) = prefs.edit().putLong("firstSync", v).apply()

    private companion object { val lock = Any() }
}
