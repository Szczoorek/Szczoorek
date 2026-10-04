class_name Tile
extends RefCounted
## A map square holding things in server stack order (OTClient Tile).

const MAX_THINGS := 10

var position: Vector3i
var things: Array[Thing] = []
var effects: Array[Effect] = []


func _init(pos: Vector3i) -> void:
	position = pos


func clean() -> void:
	things.clear()


func is_empty() -> bool:
	return things.is_empty() and effects.is_empty()


## stack_pos < 0 picks the position from the stack priority, like OTClient.
func add_thing(thing: Thing, stack_pos: int) -> void:
	thing.position = position
	if thing.is_effect():
		effects.append(thing)
		return
	var size := things.size()
	if stack_pos < 0 or stack_pos == 255:
		var priority := thing.stack_priority()
		var append := priority <= 3
		stack_pos = size
		for i in size:
			var other := things[i].stack_priority()
			if (append and other > priority) or (not append and other >= priority):
				stack_pos = i
				break
	elif stack_pos > size:
		stack_pos = size
	things.insert(stack_pos, thing)
	if things.size() > MAX_THINGS + 1:
		things.resize(MAX_THINGS + 1)


func remove_thing(thing: Thing) -> bool:
	if thing.is_effect():
		var i := effects.find(thing)
		if i >= 0:
			effects.remove_at(i)
		return i >= 0
	var idx := things.find(thing)
	if idx < 0:
		return false
	things.remove_at(idx)
	return true


func get_thing(stack_pos: int) -> Thing:
	return things[stack_pos] if stack_pos >= 0 and stack_pos < things.size() else null


func stack_pos_of(thing: Thing) -> int:
	return things.find(thing)


func get_ground() -> Item:
	if not things.is_empty() and things[0].is_item() and things[0].type and things[0].type.is_ground():
		return things[0]
	return null


func ground_speed() -> int:
	var g := get_ground()
	return g.type.ground_speed if g and g.type.ground_speed > 0 else 100


func creatures() -> Array[Creature]:
	var out: Array[Creature] = []
	for t in things:
		if t.is_creature():
			out.append(t)
	return out


func top_creature() -> Creature:
	for t in things:
		if t.is_creature():
			return t
	return null


## Topmost thing to "look" at (OTClient Tile::getTopLookThing).
func top_look_thing() -> Thing:
	for t in things:
		if t.is_creature():
			return t
	for i in range(things.size() - 1, -1, -1):
		var t := things[i]
		if t.stack_priority() == 5:
			return t
	return things.back() if not things.is_empty() else null


## Topmost thing to use (common item first, then top/bottom/ground).
func top_use_thing() -> Thing:
	for t in things:
		if t.stack_priority() == 5:
			return t
	for i in range(things.size() - 1, -1, -1):
		if not things[i].is_creature():
			return things[i]
	return null


func is_walkable() -> bool:
	if get_ground() == null:
		return false
	for t in things:
		if t.is_creature():
			var c: Creature = t
			if not c.passable:
				return false
		elif t.type and t.type.is_not_walkable():
			return false
	return true


func blocks_view() -> bool:
	for t in things:
		if t.type and (t.type.is_ground() or t.type.is_on_bottom()) and not t.type.is_dont_hide() and not t.type.is_translucent():
			return true
	return false


func light() -> Vector2i:
	var best := Vector2i.ZERO
	for t in things:
		if t.is_creature():
			var c: Creature = t
			if c.light_intensity > best.x:
				best = Vector2i(c.light_intensity, c.light_color)
		elif t.type and t.type.light_intensity > best.x:
			best = Vector2i(t.type.light_intensity, t.type.light_color)
	return best
