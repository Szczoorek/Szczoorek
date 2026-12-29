package pl.szczoorek.taniedzialki

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.core.view.isVisible
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import pl.szczoorek.taniedzialki.core.Kind
import pl.szczoorek.taniedzialki.core.Show
import pl.szczoorek.taniedzialki.core.Sync
import pl.szczoorek.taniedzialki.core.Tracked
import pl.szczoorek.taniedzialki.databinding.ItemOfferBinding

class OfferAdapter(
    private val firstSync: () -> Long,
    private val open: (Tracked) -> Unit,
    private val map: (Tracked) -> Unit,
    private val favorite: (Tracked) -> Unit,
) : ListAdapter<Tracked, OfferAdapter.Holder>(Diff) {

    class Holder(val b: ItemOfferBinding) : RecyclerView.ViewHolder(b.root)

    private object Diff : DiffUtil.ItemCallback<Tracked>() {
        override fun areItemsTheSame(a: Tracked, b: Tracked) = a.listing.id == b.listing.id
        override fun areContentsTheSame(a: Tracked, b: Tracked) = a == b
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
        Holder(ItemOfferBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) = with(holder.b) {
        val t = getItem(position)
        val l = t.listing
        val res = root.resources
        val auction = l.kind == Kind.KOWR
        price.text = if (auction) Format.day(l.auctionDate!!) else Format.price(l.price)
        size.text = Format.size(l)
        place.text = listOf(l.place, Format.distance(l)).filter { it.isNotEmpty() }.joinToString(" · ")

        val isNew = !t.gone && t.firstSeen > firstSync() && System.currentTimeMillis() - t.firstSeen < 2 * Sync.DAY
        val old = t.previousPrice
        badge.isVisible = t.gone || isNew || (old != null && l.price != null && old > l.price!!)
        badge.text = when {
            t.gone -> res.getString(R.string.badge_gone)
            isNew -> res.getString(R.string.badge_new)
            else -> res.getString(R.string.badge_cheaper, Format.price(old))
        }

        val copies = l.memberIds.size
        meta.text = listOfNotNull(
            if (auction) l.auctionInfo else l.kind.label,
            l.portal.takeIf { !auction },
            res.getQuantityString(R.plurals.copies, copies, copies).takeIf { copies > 1 },
        ).joinToString(" · ")
        val text = l.description.ifEmpty { l.title.takeIf { !auction }.orEmpty() }
        description.isVisible = text.isNotEmpty()
        description.text = text
        val note = if (t.gone) res.getString(R.string.gone_note) else Show.warning(l)
        warning.isVisible = note != null
        warning.text = note

        openButton.setOnClickListener { open(t) }
        mapButton.setOnClickListener { map(t) }
        root.setOnClickListener { open(t) }
        favoriteButton.isChecked = t.favorite
        favoriteButton.contentDescription = res.getString(if (t.favorite) R.string.unfavorite else R.string.favorite)
        favoriteButton.setOnClickListener { favorite(t) }
    }
}
