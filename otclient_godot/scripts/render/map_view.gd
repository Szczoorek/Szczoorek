class_name MapView
extends Control
## Renders the game map around the local player (OTClient MapView):
## floors from bottom to top, tiles in diagonal order, tile stacking with
## elevation, creatures with walk offsets, effects, missiles, texts, names,
## health bars and a light overlay. Also turns mouse input into game actions.

signal tile_clicked(pos: Vector3i, button: int, modifiers: int)

const TILE := 32
## Visible area in tiles (Tibia shows 15x11 around the player).
const VISIBLE := Vector2i(15, 11)

var light_enabled := true
var show_names := true
var _light_rect := TextureRect.new()
var _light_img: Image
var _light_tex: ImageTexture
var _now := 0
var _scale := 1.0
var _origin := Vector2.ZERO
var _cam := Vector3i.ZERO
var _cam_offset := Vector2.ZERO
var _overlay := Control.new()


func _ready() -> void:
	clip_contents = true
	focus_mode = Control.FOCUS_CLICK
	mouse_filter = Control.MOUSE_FILTER_STOP
	texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	var mat := CanvasItemMaterial.new()
	mat.blend_mode = CanvasItemMaterial.BLEND_MODE_MUL
	_light_rect.material = mat
	_light_rect.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
	_light_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_light_rect.stretch_mode = TextureRect.STRETCH_SCALE
	_light_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	add_child(_light_rect)
	_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	_overlay.draw.connect(_draw_overlay)
	add_child(_overlay)
	Assets.sheets_updated.connect(queue_redraw)


func _process(_delta: float) -> void:
	if Game.state != Game.State.OFFLINE:
		queue_redraw()
		_overlay.queue_redraw()


func _layout() -> void:
	var view_px := Vector2(VISIBLE * TILE)
	_scale = minf(size.x / view_px.x, size.y / view_px.y)
	if _scale >= 1.0:
		_scale = floorf(_scale * 2.0) / 2.0  # keep pixel art crisp at x1, x1.5, x2 ...
	_scale = maxf(_scale, 0.25)
	_origin = (size - view_px * _scale) / 2.0


func _draw() -> void:
	_now = Time.get_ticks_msec()
	_layout()
	draw_rect(Rect2(Vector2.ZERO, size), Color.BLACK)
	var map: GameMap = Game.map
	var lp: Creature = Game.local_player
	if lp.position.x < 0:
		_light_rect.visible = false
		return
	_cam = lp.position
	_cam_offset = lp.walk_offset(_now)
	draw_set_transform(_origin, 0.0, Vector2(_scale, _scale))

	var first := map.first_visible_floor(_cam)
	var last := map.last_visible_floor(_cam)
	for z in range(last, first - 1, -1):
		_draw_floor(map, z)

	_draw_missiles(map)
	draw_set_transform(Vector2.ZERO)
	_update_light(map, first)


## Names, health bars and texts go on a child drawn after the light layer.
func _draw_overlay() -> void:
	if Game.local_player.position.x < 0:
		return
	_draw_creature_info(Game.map, _overlay)
	_draw_texts(Game.map, _overlay)


## View coordinates -> control pixels (overlay text is drawn unscaled so it stays crisp).
func _sp(v: Vector2) -> Vector2:
	return (_origin + v * _scale).round()


func _fs(size_px: int) -> int:
	return maxi(8, int(round(size_px * clampf(_scale, 1.0, 2.0))))


## Screen position (unscaled, relative to the view) of the top-left of a tile.
func tile_screen_pos(pos: Vector3i) -> Vector2:
	var dz := _cam.z - pos.z
	var center := Vector2((VISIBLE.x - 1) / 2, (VISIBLE.y - 1) / 2)
	return (Vector2(pos.x - _cam.x + dz, pos.y - _cam.y + dz) + center) * TILE - _cam_offset


func _draw_floor(map: GameMap, z: int) -> void:
	# Draw the whole aware area (18x14), wider than the 15x11 game window.
	var dz := _cam.z - z
	var w := map.range_width() + 2
	var h := map.range_height() + 2
	var x0 := _cam.x - map.range_left - 1 - dz
	var y0 := _cam.y - map.range_top - 1 - dz
	# Diagonal order so large sprites overlap their neighbours correctly.
	for diag in w + h - 1:
		var ix := mini(diag, w - 1)
		var iy := diag - ix
		while ix >= 0 and iy < h:
			var tile := map.get_tile(Vector3i(x0 + ix, y0 + iy, z))
			if tile:
				_draw_tile(tile)
			ix -= 1
			iy += 1


func _draw_tile(tile: Tile) -> void:
	var dest := tile_screen_pos(tile.position)
	var elevation := 0
	var things := tile.things
	# 1) ground, borders and bottom items in stack order
	for thing in things:
		var prio := thing.stack_priority()
		if prio > 2:
			continue
		_draw_item(thing as Item, dest - Vector2(elevation, elevation))
		if thing.type:
			elevation = mini(elevation + thing.type.elevation, 24)
	# 2) common items, bottom of the stack first
	for i in range(things.size() - 1, -1, -1):
		var thing := things[i]
		if thing.stack_priority() != 5:
			continue
		_draw_item(thing as Item, dest - Vector2(elevation, elevation))
		if thing.type:
			elevation = mini(elevation + thing.type.elevation, 24)
	# 3) creatures (drawn on their destination tile with the walk offset)
	for i in range(things.size() - 1, -1, -1):
		var thing := things[i]
		if thing.is_creature():
			var c: Creature = thing
			var off := c.walk_offset(_now)
			_draw_creature(c, dest + off - Vector2(elevation, elevation))
	# 4) effects
	for e in tile.effects:
		var phase := e.type.phase_at(_now - e.start_ms) if e.type else 0
		SpriteDrawer.draw_thing(self, e.type, dest - Vector2(elevation, elevation), 0, tile.position.x, tile.position.y, tile.position.z, phase)
	# 5) top items
	for thing in things:
		if thing.stack_priority() == 3:
			_draw_item(thing as Item, dest)


func _draw_item(item: Item, dest: Vector2) -> void:
	if item == null or item.type == null:
		return
	var t := item.type
	var p := item.pattern()
	var phase := t.phase_at(_now + item.phase_offset) if t.phases > 1 else 0
	for layer in t.layers:
		SpriteDrawer.draw_thing(self, t, dest, layer, p.x, p.y, p.z, phase)


func _draw_creature(c: Creature, dest: Vector2) -> void:
	var dir := c.sprite_direction()
	var modulate := Color(1, 1, 1, 0.5) if c.outfit.get("look_type", 0) == 0 and c.outfit.get("look_type_ex", 0) == 0 else Color.WHITE
	SpriteDrawer.draw_outfit(self, c.outfit, dir, func(t: ThingType) -> int: return c.anim_phase(t, _now), dest, modulate)
	if c.mark_color >= 0:
		draw_rect(Rect2(dest + Vector2(1, 1), Vector2(30, 30)), Game.color_from_8bit(c.mark_color), false, 1.0)
	if c.id == Game.attacking_id:
		draw_rect(Rect2(dest, Vector2(32, 32)), Color.RED, false, 1.0)
	elif c.id == Game.following_id:
		draw_rect(Rect2(dest, Vector2(32, 32)), Color.GREEN, false, 1.0)


func _draw_missiles(map: GameMap) -> void:
	for m in map.missiles:
		if m.type == null or m.from.z != _cam.z:
			continue
		var a := tile_screen_pos(m.from)
		var b := tile_screen_pos(m.to)
		var p := m.pattern()
		SpriteDrawer.draw_thing(self, m.type, a.lerp(b, m.progress(_now)), 0, p.x, p.y, 0, 0)


func _draw_creature_info(map: GameMap, ci: CanvasItem) -> void:
	if not show_names:
		return
	var font := get_theme_default_font()
	for c in map.creatures.values():
		var cr: Creature = c
		if cr.position.z != _cam.z or cr.position.x < 0:
			continue
		var tile := map.get_tile(cr.position)
		if tile == null or tile.things.find(cr) < 0:
			continue
		var p := tile_screen_pos(cr.position) + cr.walk_offset(_now)
		var t := cr.type
		var top := p + Vector2(16, -2) - Vector2(t.displacement if t else Vector2i.ZERO)
		var color := cr.health_color()
		if cr.kind == Creature.Kind.NPC:
			color = Color8(96, 248, 248) if cr.health_percent > 0 else color
		var label := cr.name
		var fs := _fs(10)
		var tw := font.get_string_size(label, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
		var anchor := _sp(top)
		var bar_w := 28.0 * _scale
		var bar_h := maxf(4.0, 4.0 * _scale)
		_draw_outlined(ci, font, anchor + Vector2(-tw / 2.0, -bar_h - 3), label, fs, color)
		ci.draw_rect(Rect2(anchor + Vector2(-bar_w / 2, -bar_h), Vector2(bar_w, bar_h)), Color.BLACK)
		ci.draw_rect(Rect2(anchor + Vector2(-bar_w / 2 + 1, -bar_h + 1), Vector2((bar_w - 2) * cr.health_percent / 100.0, bar_h - 2)), color)


func _draw_texts(map: GameMap, ci: CanvasItem) -> void:
	var font := get_theme_default_font()
	for t in map.animated_texts:
		var pos: Vector3i = t["pos"]
		if pos.z != _cam.z:
			continue
		var age := float(_now - int(t["start"])) / 1000.0
		var p := _sp(tile_screen_pos(pos) + Vector2(16, 8 - 24 * age))
		var text: String = t["text"]
		var fs := _fs(11)
		var w := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
		_draw_outlined(ci, font, p - Vector2(w / 2.0, 0), text, fs, t["color"])
	for t in map.static_texts:
		var pos: Vector3i = t["pos"]
		if pos.z != _cam.z:
			continue
		var mode: int = t["mode"]
		var color := Color8(239, 239, 0)
		if mode == ProtocolGame.Mode.NPC_FROM_START_BLOCK or mode == ProtocolGame.Mode.NPC_TO:
			color = Color8(95, 247, 247)
		elif mode == ProtocolGame.Mode.SPELL or mode == ProtocolGame.Mode.BARK_LOW or mode == ProtocolGame.Mode.BARK_LOUD:
			color = Color8(246, 168, 0)
		var header := "%s says:" % t["name"]
		if mode == ProtocolGame.Mode.YELL:
			header = "%s yells:" % t["name"]
		elif mode == ProtocolGame.Mode.WHISPER:
			header = "%s whispers:" % t["name"]
		var p := _sp(tile_screen_pos(pos) + Vector2(16, -22))
		var fs := _fs(10)
		var line_h := fs + 2
		var lines := [header] + _wrap(font, t["text"], fs, 180 * _scale)
		var y := p.y - line_h * (lines.size() - 1)
		for line in lines:
			var w := font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
			_draw_outlined(ci, font, Vector2(p.x - w / 2.0, y), line, fs, color)
			y += line_h


func _wrap(font: Font, text: String, fs: int, width: float) -> Array:
	var out: Array = []
	var line := ""
	for word in text.split(" "):
		var cand := word if line.is_empty() else line + " " + word
		if font.get_string_size(cand, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x > width and not line.is_empty():
			out.append(line)
			line = word
		else:
			line = cand
	if not line.is_empty():
		out.append(line)
	return out


func _draw_outlined(ci: CanvasItem, font: Font, pos: Vector2, text: String, fs: int, color: Color) -> void:
	for o in [Vector2(-1, 0), Vector2(1, 0), Vector2(0, -1), Vector2(0, 1)]:
		ci.draw_string(font, pos + o, text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color.BLACK)
	ci.draw_string(font, pos, text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, color)


# --- lighting -------------------------------------------------------------------

## Per-tile light map multiplied over the scene (OTClient LightView, simplified).
func _update_light(map: GameMap, first_floor: int) -> void:
	var ambient := map.world_light
	if not light_enabled or ambient.x >= 250:
		_light_rect.visible = false
		return
	var tile_px := TILE * _scale
	var w := int(ceil(size.x / tile_px)) + 3
	var h := int(ceil(size.y / tile_px)) + 3
	if _light_img == null or _light_img.get_width() != w or _light_img.get_height() != h:
		_light_img = Image.create(w, h, false, Image.FORMAT_RGB8)
	var base := Game.color_from_8bit(ambient.y) * (ambient.x / 255.0)
	base = Color(maxf(base.r, 0.08), maxf(base.g, 0.08), maxf(base.b, 0.08))
	if _cam.z > GameMap.SEA_FLOOR:
		base = Color(0.08, 0.08, 0.08)
	_light_img.fill(base)
	var cx := w / 2
	var cy := h / 2
	var sources: Array = []
	for y in range(-cy - 4, h - cy + 4):
		for x in range(-cx - 4, w - cx + 4):
			for z in range(first_floor, _cam.z + 1):
				var dz := _cam.z - z
				var tile := map.get_tile(Vector3i(_cam.x + x - dz, _cam.y + y - dz, z))
				if tile:
					var l := tile.light()
					if l.x > 0:
						sources.append([Vector2(x + cx, y + cy), l])
	var lp: Creature = Game.local_player
	if lp.light_intensity > 0:
		sources.append([Vector2(cx, cy), Vector2i(lp.light_intensity, lp.light_color)])
	for s in sources:
		var center: Vector2 = s[0]
		var l: Vector2i = s[1]
		var color := Game.color_from_8bit(l.y)
		var radius := float(l.x)
		for y in h:
			for x in w:
				var d := center.distance_to(Vector2(x, y))
				if d > radius:
					continue
				var k := 1.0 - d / (radius + 0.5)
				var cur := _light_img.get_pixel(x, y)
				_light_img.set_pixel(x, y, Color(maxf(cur.r, color.r * k), maxf(cur.g, color.g * k), maxf(cur.b, color.b * k)))
	if _light_tex == null or _light_tex.get_width() != w or _light_tex.get_height() != h:
		_light_tex = ImageTexture.create_from_image(_light_img)
	else:
		_light_tex.update(_light_img)
	_light_rect.texture = _light_tex
	_light_rect.visible = true
	var center := Vector2((VISIBLE.x - 1) / 2, (VISIBLE.y - 1) / 2)
	_light_rect.position = _origin + (center - Vector2(cx, cy)) * tile_px - _cam_offset * _scale
	_light_rect.size = Vector2(w, h) * tile_px


# --- input ----------------------------------------------------------------------

func screen_to_tile(p: Vector2) -> Vector3i:
	var local := (p - _origin) / _scale + _cam_offset
	var center := Vector2((VISIBLE.x - 1) / 2, (VISIBLE.y - 1) / 2)
	var t := (local / TILE - center).floor()
	return Vector3i(_cam.x + int(t.x), _cam.y + int(t.y), _cam.z)


func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed:
		var mb: InputEventMouseButton = event
		if mb.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_RIGHT, MOUSE_BUTTON_MIDDLE]:
			grab_focus()
			var mods := 0
			if mb.shift_pressed: mods |= KEY_MASK_SHIFT
			if mb.ctrl_pressed: mods |= KEY_MASK_CTRL
			if mb.alt_pressed: mods |= KEY_MASK_ALT
			tile_clicked.emit(_visible_tile_at(mb.position), mb.button_index, mods)
			accept_event()


## Picks the highest visible floor that has a tile under the cursor.
func _visible_tile_at(p: Vector2) -> Vector3i:
	var base := screen_to_tile(p)
	var map: GameMap = Game.map
	var first := map.first_visible_floor(_cam)
	for z in range(first, _cam.z + 1):
		var dz := _cam.z - z
		var pos := Vector3i(base.x - dz, base.y - dz, z)
		var tile := map.get_tile(pos)
		if tile and not tile.things.is_empty():
			return pos
	return base
