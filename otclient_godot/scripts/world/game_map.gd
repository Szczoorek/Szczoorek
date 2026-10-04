class_name GameMap
extends RefCounted
## Known part of the world around the player (OTClient Map).

const SEA_FLOOR := 7
const UNDERGROUND_FLOOR := 8
const AWARE_UNDERGROUND_FLOOR_RANGE := 2
const MAX_Z := 15

var tiles := {}            # Vector3i -> Tile
var creatures := {}        # id -> Creature
var central := Vector3i(0, 0, 7)
## Aware range (OTClient AwareRange: left 8, top 6, right 9, bottom 7 => 18x14).
var range_left := 8
var range_top := 6
var range_right := 9
var range_bottom := 7
var world_light := Vector2i(250, 215)   # intensity, color
var missiles: Array[Missile] = []
var animated_texts: Array[Dictionary] = []   # {text, color, pos, start}
var static_texts: Array[Dictionary] = []     # {name, mode, text, pos, start, duration}
var version := 0                              # bumped on every change (for redraws)


func clear() -> void:
	tiles.clear()
	creatures.clear()
	missiles.clear()
	animated_texts.clear()
	static_texts.clear()
	version += 1


func range_width() -> int:
	return range_left + range_right + 1


func range_height() -> int:
	return range_top + range_bottom + 1


func set_aware_range(x_range: int, y_range: int) -> void:
	range_left = x_range / 2 - (x_range + 1) % 2
	range_top = y_range / 2 - (y_range + 1) % 2
	range_right = x_range / 2
	range_bottom = y_range / 2


func get_tile(pos: Vector3i) -> Tile:
	return tiles.get(pos)


func get_or_create_tile(pos: Vector3i) -> Tile:
	var t: Tile = tiles.get(pos)
	if t == null:
		t = Tile.new(pos)
		tiles[pos] = t
	return t


func clean_tile(pos: Vector3i) -> void:
	var t: Tile = tiles.get(pos)
	if t:
		for thing in t.things:
			if thing.is_creature():
				# keep the creature object known; it is re-added when seen again
				pass
		t.clean()
		if t.effects.is_empty():
			tiles.erase(pos)
	version += 1


func add_thing(thing: Thing, pos: Vector3i, stack_pos: int = -1) -> void:
	if thing == null:
		return
	var tile := get_or_create_tile(pos)
	if thing.is_creature():
		var c: Creature = thing
		var old := c.position
		# A creature can only be on one tile.
		if old.x >= 0:
			var old_tile: Tile = tiles.get(old)
			if old_tile and old_tile != tile:
				old_tile.remove_thing(c)
		creatures[c.id] = c
	tile.add_thing(thing, stack_pos)
	version += 1


func remove_thing(thing: Thing) -> bool:
	if thing == null:
		return false
	var tile: Tile = tiles.get(thing.position)
	if tile == null:
		return false
	var ok := tile.remove_thing(thing)
	if tile.is_empty():
		tiles.erase(tile.position)
	version += 1
	return ok


func get_thing(pos: Vector3i, stack_pos: int) -> Thing:
	var t: Tile = tiles.get(pos)
	return t.get_thing(stack_pos) if t else null


func get_creature(id: int) -> Creature:
	return creatures.get(id)


func remove_creature_by_id(id: int) -> void:
	var c: Creature = creatures.get(id)
	if c:
		remove_thing(c)
		creatures.erase(id)


func add_effect(effect: Effect, pos: Vector3i) -> void:
	get_or_create_tile(pos).add_thing(effect, -1)
	version += 1


## Drops tiles far outside the aware area so memory stays bounded.
func prune(margin: int = 4) -> void:
	var dead: Array = []
	for pos in tiles.keys():
		var dz: int = central.z - pos.z
		var x: int = pos.x + dz
		var y: int = pos.y + dz
		if x < central.x - range_left - margin or x > central.x + range_right + margin \
				or y < central.y - range_top - margin or y > central.y + range_bottom + margin \
				or absi(dz) > AWARE_UNDERGROUND_FLOOR_RANGE + 6:
			dead.append(pos)
	for pos in dead:
		var t: Tile = tiles[pos]
		for thing in t.things:
			if thing.is_creature() and thing.position == pos:
				creatures.erase((thing as Creature).id)
		tiles.erase(pos)


## Highest floor (lowest z) visible from the camera
## (OTClient MapView::calcFirstVisibleFloor).
func first_visible_floor(cam: Vector3i) -> int:
	var first := 0
	if cam.z > SEA_FLOOR:
		first = maxi(cam.z - AWARE_UNDERGROUND_FLOOR_RANGE, UNDERGROUND_FLOOR)
	for ix in range(-1, 2):
		for iy in range(-1, 2):
			if first >= cam.z:
				break
			var pos := Vector3i(cam.x + ix, cam.y + iy, cam.z)
			var look_possible := is_look_possible(pos)
			if not ((ix == 0 and iy == 0) or (absi(ix) != absi(iy) and look_possible)):
				continue
			var upper := pos
			var covered := pos
			while covered.z > 0 and upper.z > 0:
				covered = Vector3i(covered.x - 1, covered.y - 1, covered.z - 1)
				upper = Vector3i(upper.x, upper.y, upper.z - 1)
				if upper.z < first:
					break
				var t := get_tile(upper)
				if t and _limits_view(t, not look_possible):
					first = upper.z + 1
					break
				t = get_tile(covered)
				if t and _limits_view(t, look_possible):
					first = covered.z + 1
					break
	return clampi(first, 0, cam.z)


func is_look_possible(pos: Vector3i) -> bool:
	var t := get_tile(pos)
	if t == null:
		return true
	for thing in t.things:
		if thing.type and thing.type.blocks_projectile():
			return false
	return true


func _limits_view(t: Tile, free_view: bool) -> bool:
	var first := t.get_thing(0)
	if first == null or first.type == null or first.type.is_dont_hide():
		return false
	if first.type.is_ground():
		return true
	if free_view:
		return first.type.is_on_bottom()
	return first.type.is_on_bottom() and first.type.blocks_projectile()


func last_visible_floor(cam: Vector3i) -> int:
	if cam.z > SEA_FLOOR:
		return mini(cam.z + AWARE_UNDERGROUND_FLOOR_RANGE, MAX_Z)
	return SEA_FLOOR
