class_name ItemSlot
extends Control
## 34x34 slot that draws an item sprite and its count (inventory/containers).

var item: Item:
	set(v):
		item = v
		queue_redraw()
var placeholder := ""


func _init() -> void:
	custom_minimum_size = Vector2(34, 34)
	texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST


func _ready() -> void:
	Assets.sheets_updated.connect(queue_redraw)


func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.12, 0.12, 0.14))
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.35, 0.35, 0.4), false, 1.0)
	var font := get_theme_default_font()
	if item == null or item.type == null:
		if not placeholder.is_empty():
			draw_string(font, Vector2(3, size.y / 2 + 4), placeholder, HORIZONTAL_ALIGNMENT_LEFT, size.x - 6, 9, Color(0.5, 0.5, 0.55))
		return
	var t := item.type
	var sid := t.get_sprite_id(0, 0, 0, 0, 0)
	if item.type.is_stackable():
		var p := item.pattern()
		sid = t.get_sprite_id(0, p.x, p.y, 0, 0)
	var tex := Assets.sprites.sheet_texture(sid)
	if tex:
		var region := Assets.sprites.sprite_region(sid)
		var scale := minf(32.0 / region.size.x, 32.0 / region.size.y)
		var dst_size := Vector2(region.size) * scale
		draw_texture_rect_region(tex, Rect2((size - dst_size) / 2, dst_size), region)
	if item.count > 1 and t.is_stackable():
		var s := str(item.count)
		var w := font.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, 10).x
		draw_string(font, Vector2(size.x - w - 2, size.y - 2) + Vector2(1, 1), s, HORIZONTAL_ALIGNMENT_LEFT, -1, 10, Color.BLACK)
		draw_string(font, Vector2(size.x - w - 2, size.y - 2), s, HORIZONTAL_ALIGNMENT_LEFT, -1, 10, Color(0.9, 0.9, 0.9))


func _get_tooltip(_at: Vector2) -> String:
	return item.name() if item else placeholder
