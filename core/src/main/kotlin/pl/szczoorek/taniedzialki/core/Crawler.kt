package pl.szczoorek.taniedzialki.core

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.GZIPInputStream

fun interface Fetcher {
    @Throws(IOException::class)
    fun get(url: String): String
}

class HttpFetcher : Fetcher {
    override fun get(url: String): String {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 20_000
            c.readTimeout = 30_000
            c.setRequestProperty("User-Agent", "TanieDzialki/1.0 (Android)")
            c.setRequestProperty("Accept-Encoding", "gzip")
            c.setRequestProperty("Accept-Language", "pl")
            val code = c.responseCode
            if (code != 200) throw IOException("HTTP $code: $url")
            val body = if (c.contentEncoding == "gzip") GZIPInputStream(c.inputStream) else c.inputStream
            return body.use { it.readBytes().toString(Charsets.UTF_8) }
        } finally {
            c.disconnect()
        }
    }
}

/** Pobiera strony po kolei, z przerwą między nimi, żeby nie obciążać portali. */
class Crawler(
    private val fetcher: Fetcher,
    private val pauseMs: Long = 700,
    private val onError: (String, Exception) -> Unit = { _, _ -> },
) {
    private class Source(val key: String, val load: (key: String) -> Sequence<List<Listing>>)

    private val sources: List<Source> =
        listOf(Source("kowr") { k -> sequenceOf(Unit).map { Kowr.parse(page(Kowr.URL), k) } }) +
            listOf(
                "powiat-kolobrzeski", "powiat-koszalinski", "koszalin", "powiat-bialogardzki",
                "powiat-slawienski", "powiat-swidwinski",
            ).map { path -> Source("adresowo/$path") { k -> adresowo(path, k) } } +
            Geo.gminy.keys.map { g ->
                Source("cenadzialki/$g") { k -> sequenceOf(Unit).map { CenaDzialki.parse(page(CenaDzialki.BASE + g), g, k) } }
            }

    val sourceCount: Int get() = sources.size

    fun run(progress: (done: Int, total: Int) -> Unit = { _, _ -> }): Crawl {
        val listings = mutableListOf<Listing>()
        val failed = linkedSetOf<String>()
        val ok = linkedSetOf<String>()
        sources.forEachIndexed { i, s ->
            progress(i, sources.size)
            try {
                for (part in s.load(s.key)) listings += part
                ok += s.key
            } catch (e: InterruptedException) {
                throw e
            } catch (e: Exception) {
                failed += s.key
                onError(s.key, e)
            }
        }
        progress(sources.size, sources.size)
        return Crawl(listings, failed, ok)
    }

    private fun adresowo(path: String, key: String) = sequence {
        var url = "/dzialki/$path/"
        for (n in 1..MAX_PAGES) {
            val html = page(Adresowo.BASE + url)
            yield(Adresowo.parse(html, key))
            url = Adresowo.nextPage(html, path, n) ?: break
        }
    }

    private fun page(url: String): String {
        if (Thread.interrupted()) throw InterruptedException()
        if (pauseMs > 0) Thread.sleep(pauseMs)
        return fetcher.get(url)
    }

    private companion object { const val MAX_PAGES = 12 }
}
