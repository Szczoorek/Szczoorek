class_name Item
extends Thing
## A map/inventory/container item.

var id := 0
var count := 1
## Random animation offset so identical animated items do not move in sync.
var phase_offset := 0
var tier := 0


static func create(item_id: int) -> Item:
	var it := Item.new()
	it.id = item_id
	it.type = Assets.get_item(item_id)
	it.phase_offset = randi() % 10000
	return it


func is_item() -> bool:
	return true


func name() -> String:
	return type.name if type and not type.name.is_empty() else "item %d" % id


## Pattern selection for stackables/fluids (OTClient Item::calculatePatterns).
func pattern() -> Vector3i:
	if type == null:
		return Vector3i.ZERO
	var px := type.pattern_x
	var py := type.pattern_y
	if type.is_stackable() and px == 4 and py == 2:
		var c := count
		var idx := 0
		if c <= 0: idx = 0
		elif c < 5: idx = c - 1
		elif c < 10: idx = 4
		elif c < 25: idx = 5
		elif c < 50: idx = 6
		else: idx = 7
		return Vector3i(idx % 4, idx / 4, 0)
	if type.is_hangable():
		return Vector3i.ZERO
	if type.is_splash() or type.is_fluid_container():
		var color := _fluid_color(count)
		return Vector3i((color % 4) % px, (color / 4) % py, 0)
	return Vector3i(position.x % px, position.y % py, position.z % type.pattern_z) if position.x >= 0 else Vector3i.ZERO


static func _fluid_color(subtype: int) -> int:
	# Fluid id -> sprite colour index (OTClient fluid mapping, client >= 7.80).
	const MAP := [0, 1, 7, 3, 3, 2, 4, 3, 5, 6, 7, 2, 5, 3, 5, 6, 3, 3, 8, 10, 9]
	return MAP[subtype] if subtype >= 0 and subtype < MAP.size() else 0
