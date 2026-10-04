class_name AppearancesLoader
extends RefCounted
## Decodes appearances.dat (protobuf, see OTClient src/protobuf/appearances.proto)
## into ThingType objects, mirroring ThingType::unserializeAppearance.

## Returns [items, outfits, effects, missiles]; each is an Array indexed by id
## (null where no appearance exists). `sprite_size` maps a sprite id to its
## pixel size (Vector2i) using the sprite sheet catalog.
static func load_appearances(data: PackedByteArray, sprite_size: Callable) -> Array:
	var lists: Array = [[], [], [], []]
	var r := ProtobufReader.new(data)
	while r.next_field():
		if r.field >= 1 and r.field <= 4 and r.wire == 2:
			var category: int = r.field - 1
			var t := _parse_appearance(r.read_message(), category, sprite_size)
			var list: Array = lists[category]
			if t.id >= list.size():
				list.resize(t.id + 1)
			list[t.id] = t
		else:
			r.skip_field()
	return lists


static func _parse_appearance(r: ProtobufReader, category: int, sprite_size: Callable) -> ThingType:
	var t := ThingType.new()
	t.category = category
	var groups: Array = []
	while r.next_field():
		match r.field:
			1:
				t.id = r.read_varint()
			2:
				groups.append(_parse_frame_group(r.read_message()))
			3:
				_parse_flags(r.read_message(), t)
			4:
				t.name = r.read_string()
			5:
				t.description = r.read_string()
			_:
				r.skip_field()
	_apply_frame_groups(t, groups, sprite_size)
	return t


static func _parse_frame_group(r: ProtobufReader) -> Dictionary:
	var g := {
		"type": 0, "px": 1, "py": 1, "pz": 1, "layers": 1,
		"sprites": PackedInt64Array(), "durations": PackedInt32Array(), "opaque": false,
		"loop": 0,
	}
	while r.next_field():
		match r.field:
			1:
				g["type"] = r.read_varint()
			3:
				var s := r.read_message()
				while s.next_field():
					match s.field:
						1: g["px"] = maxi(1, s.read_varint())
						2: g["py"] = maxi(1, s.read_varint())
						3: g["pz"] = maxi(1, s.read_varint())
						4: g["layers"] = maxi(1, s.read_varint())
						5:
							var ids: PackedInt64Array = g["sprites"]
							s.read_uint32_list(ids)
							g["sprites"] = ids
						6:
							_parse_animation(s.read_message(), g)
						8:
							g["opaque"] = s.read_bool()
						_:
							s.skip_field()
			_:
				r.skip_field()
	return g


static func _parse_animation(r: ProtobufReader, g: Dictionary) -> void:
	var durations := PackedInt32Array()
	while r.next_field():
		match r.field:
			4:
				g["loop"] = r.read_int32()
			6:
				var p := r.read_message()
				var dmin := 100
				var dmax := 100
				while p.next_field():
					match p.field:
						1: dmin = p.read_varint()
						2: dmax = p.read_varint()
						_: p.skip_field()
				durations.append(maxi(1, (dmin + dmax) / 2))
			_:
				r.skip_field()
	g["durations"] = durations


static func _apply_frame_groups(t: ThingType, groups: Array, sprite_size: Callable) -> void:
	if groups.is_empty():
		t.groups = [{"start": 0, "count": 1, "durations": PackedInt32Array([100]), "total": 100}]
		return
	var tx := 1
	var ty := 1
	var tz := 1
	var tl := 1
	for g in groups:
		tx = maxi(tx, g["px"])
		ty = maxi(ty, g["py"])
		tz = maxi(tz, g["pz"])
		tl = maxi(tl, g["layers"])
	t.pattern_x = tx
	t.pattern_y = ty
	t.pattern_z = tz
	t.layers = tl
	var ids := PackedInt64Array()
	var phase_start := 0
	for g in groups:
		var count := maxi(1, (g["durations"] as PackedInt32Array).size())
		var src: PackedInt64Array = g["sprites"]
		var gx: int = g["px"]
		var gy: int = g["py"]
		var gz: int = g["pz"]
		var gl: int = g["layers"]
		# Remap to the largest pattern grid so a single index formula works
		# for every frame group (same approach as OTClient).
		for a in count:
			for z in tz:
				for y in ty:
					for x in tx:
						for l in tl:
							var si := ((((a * gz + mini(z, gz - 1)) * gy + mini(y, gy - 1)) * gx + mini(x, gx - 1)) * gl + mini(l, gl - 1))
							ids.append(src[si] if si < src.size() else 0)
		var durations: PackedInt32Array = g["durations"]
		if durations.is_empty():
			durations = PackedInt32Array([100])
		var total := 0
		for d in durations:
			total += d
		t.groups.append({"start": phase_start, "count": count, "durations": durations, "total": total, "type": g["type"], "loop": g["loop"]})
		phase_start += count
		t.opaque = t.opaque or g["opaque"]
	t.sprite_ids = ids
	t.phases = phase_start
	var first := 0
	for sid in ids:
		if sid != 0:
			first = sid
			break
	if first != 0 and sprite_size.is_valid():
		var px: Vector2i = sprite_size.call(first)
		t.size = Vector2i(maxi(1, px.x / 32), maxi(1, px.y / 32))


static func _parse_flags(r: ProtobufReader, t: ThingType) -> void:
	while r.next_field():
		var f := r.field
		match f:
			1:  # bank
				var m := r.read_message()
				t.flags |= ThingType.GROUND
				while m.next_field():
					if m.field == 1:
						t.ground_speed = m.read_varint()
					else:
						m.skip_field()
			10, 11:  # write / write_once
				var m := r.read_message()
				t.flags |= ThingType.WRITABLE if f == 10 else ThingType.WRITABLE_ONCE
				while m.next_field():
					if m.field == 1:
						t.max_text_length = m.read_varint()
					else:
						m.skip_field()
			21:  # hook
				var m := r.read_message()
				while m.next_field():
					var v := m.read_varint()
					t.flags |= ThingType.HOOK_SOUTH if v == 1 else ThingType.HOOK_EAST
			23:  # light
				var m := r.read_message()
				t.flags |= ThingType.LIGHT
				while m.next_field():
					match m.field:
						1: t.light_intensity = m.read_varint()
						2: t.light_color = m.read_varint()
						_: m.skip_field()
			26:  # shift
				var m := r.read_message()
				while m.next_field():
					match m.field:
						1: t.displacement.x = m.read_varint()
						2: t.displacement.y = m.read_varint()
						_: m.skip_field()
			27:  # height
				var m := r.read_message()
				while m.next_field():
					if m.field == 1:
						t.elevation = m.read_varint()
					else:
						m.skip_field()
			30:  # automap
				var m := r.read_message()
				while m.next_field():
					if m.field == 1:
						t.minimap_color = m.read_varint()
					else:
						m.skip_field()
			34:  # clothes
				var m := r.read_message()
				while m.next_field():
					if m.field == 1:
						t.cloth_slot = m.read_varint()
					else:
						m.skip_field()
			36:  # market
				var m := r.read_message()
				while m.next_field():
					if m.field == 1:
						t.market_category = m.read_varint()
					else:
						m.skip_field()
			48:  # upgrade classification
				var m := r.read_message()
				while m.next_field():
					if m.field == 1:
						t.classification = m.read_varint()
					else:
						m.skip_field()
			2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 25, 28, 29, 32, 33, 39, 42, 45, 46, 53, 54, 55, 56, 57:
				if r.wire != 0:
					r.skip_field()
					continue
				var on := r.read_bool()
				# OTClient treats `bottom` and `top` as set whenever present.
				if not on and f != 3 and f != 4:
					continue
				t.flags |= _BOOL_FLAGS.get(f, 0)
			_:
				r.skip_field()


const _BOOL_FLAGS := {
	2: ThingType.GROUND_BORDER,
	3: ThingType.ON_BOTTOM,
	4: ThingType.ON_TOP,
	5: ThingType.CONTAINER,
	6: ThingType.STACKABLE,
	7: ThingType.USABLE,
	8: ThingType.FORCE_USE,
	9: ThingType.MULTI_USE,
	12: ThingType.SPLASH,
	13: ThingType.NOT_WALKABLE,
	14: ThingType.NOT_MOVEABLE,
	15: ThingType.BLOCK_PROJECTILE,
	16: ThingType.NOT_PATHABLE,
	17: ThingType.NO_MOVE_ANIMATION,
	18: ThingType.PICKUPABLE,
	19: ThingType.FLUID_CONTAINER,
	20: ThingType.HANGABLE,
	22: ThingType.ROTATEABLE,
	24: ThingType.DONT_HIDE,
	25: ThingType.TRANSLUCENT,
	28: ThingType.LYING_CORPSE,
	29: ThingType.ANIMATE_ALWAYS,
	32: ThingType.FULL_GROUND,
	33: ThingType.IGNORE_LOOK,
	39: ThingType.TOP_EFFECT,
	42: ThingType.CORPSE,
	45: ThingType.AMMO,
	46: ThingType.PODIUM,
	53: ThingType.WEAR_OUT,
	54: ThingType.CLOCK_EXPIRE,
	55: ThingType.EXPIRE,
	56: ThingType.EXPIRE_STOP,
	57: ThingType.DECO_KIT,
}
