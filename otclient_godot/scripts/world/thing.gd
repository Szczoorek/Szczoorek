class_name Thing
extends RefCounted
## Base for everything that lives on a tile (OTClient Thing).

var type: ThingType
var position := Vector3i(-1, -1, -1)


func is_item() -> bool:
	return false


func is_creature() -> bool:
	return false


func is_effect() -> bool:
	return false


## Draw/stack priority used by Tile ordering: 0 ground, 1 border, 2 bottom,
## 3 top, 4 creature, 5 common item.
func stack_priority() -> int:
	if is_creature():
		return 4
	if type == null:
		return 5
	if type.is_ground():
		return 0
	if type.is_ground_border():
		return 1
	if type.is_on_bottom():
		return 2
	if type.is_on_top():
		return 3
	return 5
