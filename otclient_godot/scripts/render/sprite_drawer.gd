class_name SpriteDrawer
extends RefCounted
## Draws ThingType sprites onto a CanvasItem and builds colourised outfit
## textures (OTClient's outfit shader done once on the CPU and cached).

const HSI_H_STEPS := 19
const HSI_SI_VALUES := 7
const MAX_OUTFIT_CACHE := 2048

static var _outfit_cache := {}
static var _palette: Array[Color] = []


## Draws one sprite of `t` with its bottom-right corner at the bottom-right of
## the 32x32 tile whose top-left is `dest`. Returns false if not loaded yet.
static func draw_thing(ci: CanvasItem, t: ThingType, dest: Vector2, layer: int, px: int, py: int, pz: int, phase: int, modulate: Color = Color.WHITE) -> bool:
	if t == null:
		return true
	var sid := t.get_sprite_id(layer, px, py, pz, phase)
	if sid == 0:
		return true
	var tex := Assets.sprites.sheet_texture(sid)
	if tex == null:
		return false
	var region := Assets.sprites.sprite_region(sid)
	var pos := dest - Vector2(t.displacement) - Vector2((region.size.x - 32), (region.size.y - 32))
	ci.draw_texture_rect_region(tex, Rect2(pos, region.size), region, modulate)
	return true


## Draws a full creature outfit (mount, base, addons) at `dest`.
static func draw_outfit(ci: CanvasItem, outfit: Dictionary, dir: int, phase_for: Callable, dest: Vector2, modulate: Color = Color.WHITE) -> void:
	var look_type: int = outfit.get("look_type", 0)
	if look_type == 0:
		var ex: int = outfit.get("look_type_ex", 0)
		if ex != 0:
			var it := Assets.get_item(ex)
			draw_thing(ci, it, dest, 0, 0, 0, 0, phase_for.call(it), modulate)
		return
	var t := Assets.get_outfit(look_type)
	if t == null:
		return
	var mount_id: int = outfit.get("mount", 0)
	var pz := 0
	if mount_id != 0:
		var mt := Assets.get_outfit(mount_id)
		if mt:
			draw_thing(ci, mt, dest, 0, dir, 0, 0, phase_for.call(mt), modulate)
			pz = mini(1, t.pattern_z - 1)
	var phase: int = phase_for.call(t)
	var addons: int = outfit.get("addons", 0)
	for py in t.pattern_y:
		if py > 0 and (addons & (1 << (py - 1))) == 0:
			continue
		if t.layers >= 2:
			var tex := colored_outfit(t, dir, py, pz, phase, outfit)
			if tex == null:
				continue
			var sid := t.get_sprite_id(0, dir, py, pz, phase)
			var size := Assets.sprites.sprite_size(sid)
			var pos := dest - Vector2(t.displacement) - Vector2(size.x - 32, size.y - 32)
			ci.draw_texture_rect(tex, Rect2(pos, size), false, modulate)
		else:
			draw_thing(ci, t, dest, 0, dir, py, pz, phase, modulate)


## Base layer tinted through the template layer (yellow=head, red=body,
## green=legs, blue=feet), like OTClient's outfit shader.
static func colored_outfit(t: ThingType, dir: int, py: int, pz: int, phase: int, outfit: Dictionary) -> Texture2D:
	var base_id := t.get_sprite_id(0, dir, py, pz, phase)
	var mask_id := t.get_sprite_id(1, dir, py, pz, phase)
	var key := "%d:%d:%d:%d:%d:%d" % [base_id, mask_id, outfit.get("head", 0), outfit.get("body", 0), outfit.get("legs", 0), outfit.get("feet", 0)]
	if _outfit_cache.has(key):
		return _outfit_cache[key]
	var base_img := Assets.sprites.sheet_image(base_id)
	var mask_img := Assets.sprites.sheet_image(mask_id) if mask_id != 0 else null
	if base_img == null or (mask_id != 0 and mask_img == null):
		return null
	var br := Assets.sprites.sprite_region(base_id)
	var img := base_img.get_region(br)
	if mask_img:
		var mask := mask_img.get_region(Assets.sprites.sprite_region(mask_id))
		_tint(img, mask, outfit_color(outfit.get("head", 0)), outfit_color(outfit.get("body", 0)), outfit_color(outfit.get("legs", 0)), outfit_color(outfit.get("feet", 0)))
	var tex := ImageTexture.create_from_image(img)
	if _outfit_cache.size() > MAX_OUTFIT_CACHE:
		_outfit_cache.clear()
	_outfit_cache[key] = tex
	return tex


static func _tint(img: Image, mask: Image, head: Color, body: Color, legs: Color, feet: Color) -> void:
	var data := img.get_data()
	var m := mask.get_data()
	var n := mini(data.size(), m.size())
	var i := 0
	while i < n:
		if m[i + 3] > 0:
			var r := m[i]
			var g := m[i + 1]
			var b := m[i + 2]
			var c := Color.WHITE
			var hit := true
			if r > 25 and g > 25:
				c = head
			elif r > 25:
				c = body
			elif g > 25:
				c = legs
			elif b > 25:
				c = feet
			else:
				hit = false
			if hit:
				data[i] = int(data[i] * c.r)
				data[i + 1] = int(data[i + 1] * c.g)
				data[i + 2] = int(data[i + 2] * c.b)
		i += 4
	img.set_data(img.get_width(), img.get_height(), false, Image.FORMAT_RGBA8, data)


## Tibia outfit palette (OTClient Outfit::getColor).
static func outfit_color(index: int) -> Color:
	if _palette.is_empty():
		for i in HSI_H_STEPS * HSI_SI_VALUES:
			_palette.append(_compute_color(i))
	return _palette[index] if index >= 0 and index < _palette.size() else _palette[0]


static func _compute_color(color: int) -> Color:
	var loc1 := 0.0
	var loc2 := 0.0
	var loc3 := 0.0
	if color % HSI_H_STEPS != 0:
		loc1 = (color % HSI_H_STEPS) / 18.0
		loc2 = 1.0
		loc3 = 1.0
		match color / HSI_H_STEPS:
			0: loc2 = 0.25; loc3 = 1.00
			1: loc2 = 0.25; loc3 = 0.75
			2: loc2 = 0.50; loc3 = 0.75
			3: loc2 = 0.667; loc3 = 0.75
			4: loc2 = 1.00; loc3 = 1.00
			5: loc2 = 1.00; loc3 = 0.75
			6: loc2 = 1.00; loc3 = 0.50
	else:
		loc3 = 1.0 - float(color) / HSI_H_STEPS / HSI_SI_VALUES
	if loc3 == 0.0:
		return Color(0, 0, 0, 0)
	if loc2 == 0.0:
		var v := int(loc3 * 255) / 255.0
		return Color(v, v, v)
	var red := 0.0
	var green := 0.0
	var blue := 0.0
	if loc1 < 1.0 / 6.0:
		red = loc3
		blue = loc3 * (1 - loc2)
		green = blue + (loc3 - blue) * 6 * loc1
	elif loc1 < 2.0 / 6.0:
		green = loc3
		blue = loc3 * (1 - loc2)
		red = green - (loc3 - blue) * (6 * loc1 - 1)
	elif loc1 < 3.0 / 6.0:
		green = loc3
		red = loc3 * (1 - loc2)
		blue = red + (loc3 - red) * (6 * loc1 - 2)
	elif loc1 < 4.0 / 6.0:
		blue = loc3
		red = loc3 * (1 - loc2)
		green = blue - (loc3 - red) * (6 * loc1 - 3)
	elif loc1 < 5.0 / 6.0:
		blue = loc3
		green = loc3 * (1 - loc2)
		red = green + (loc3 - green) * (6 * loc1 - 4)
	else:
		red = loc3
		green = loc3 * (1 - loc2)
		blue = red - (loc3 - green) * (6 * loc1 - 5)
	return Color8(int(red * 255), int(green * 255), int(blue * 255))
