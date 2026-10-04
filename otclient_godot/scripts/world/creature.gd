class_name Creature
extends Thing
## Player, monster or NPC (OTClient Creature/Player/Monster/Npc).

enum Kind { PLAYER, MONSTER, NPC, SUMMON_OWN, SUMMON_OTHER, HIDDEN }
enum Dir { NORTH, EAST, SOUTH, WEST, NORTH_EAST, SOUTH_EAST, SOUTH_WEST, NORTH_WEST }

const DIR_OFFSETS := [
	Vector2i(0, -1), Vector2i(1, 0), Vector2i(0, 1), Vector2i(-1, 0),
	Vector2i(1, -1), Vector2i(1, 1), Vector2i(-1, 1), Vector2i(-1, -1),
]

var id := 0
var name := ""
var kind := Kind.MONSTER
var health_percent := 100
var direction := Dir.SOUTH
## {look_type, head, body, legs, feet, addons, mount, look_type_ex}
var outfit := {"look_type": 0, "head": 0, "body": 0, "legs": 0, "feet": 0, "addons": 0, "mount": 0, "look_type_ex": 0}
var light_intensity := 0
var light_color := 0
var speed := 0
var base_speed := 0
var skull := 0
var shield := 0
var emblem := 0
var icon := 0
var passable := false
var vocation := 0
var master_id := 0
var mark_color := -1
var typing := false

# walking state
var walking := false
var walk_from := Vector3i.ZERO
var walk_start_ms := 0
var walk_duration_ms := 0
var _anim_ms := 0


func is_creature() -> bool:
	return true


func is_player() -> bool:
	return kind == Kind.PLAYER


func is_npc() -> bool:
	return kind == Kind.NPC


func turn(dir: int) -> void:
	if dir >= 0 and dir <= 7:
		direction = dir


## Starts the step animation from `from` to the current position.
func walk(from: Vector3i, duration_ms: int, now_ms: int) -> void:
	walk_from = from
	walk_start_ms = now_ms
	walk_duration_ms = maxi(duration_ms, 50)
	walking = true
	var d := Vector2i(position.x - from.x, position.y - from.y)
	direction = direction_from_offset(d, direction)


func stop_walk() -> void:
	walking = false


func update(now_ms: int) -> void:
	if walking and now_ms - walk_start_ms >= walk_duration_ms:
		walking = false


func walk_progress(now_ms: int) -> float:
	if not walking:
		return 1.0
	return clampf(float(now_ms - walk_start_ms) / walk_duration_ms, 0.0, 1.0)


## Pixel offset from the creature's tile caused by an ongoing step.
func walk_offset(now_ms: int) -> Vector2:
	if not walking:
		return Vector2.ZERO
	var remaining := 1.0 - walk_progress(now_ms)
	return Vector2(walk_from.x - position.x, walk_from.y - position.y) * 32.0 * remaining


## Diagonals collapse to east/west for sprite selection, as in Tibia.
func sprite_direction() -> int:
	match direction:
		Dir.NORTH_EAST, Dir.SOUTH_EAST:
			return Dir.EAST
		Dir.NORTH_WEST, Dir.SOUTH_WEST:
			return Dir.WEST
	return direction


## Animation phase: moving group while walking, idle group otherwise.
func anim_phase(t: ThingType, now_ms: int) -> int:
	if t == null:
		return 0
	if walking and t.groups.size() > 1:
		var count := t.group_phase_count(1)
		var step := int(walk_progress(now_ms) * count * 0.999)
		return t.group_start(1) + step % count
	if walking and t.groups.size() == 1 and t.phases > 1:
		return 1 + int(walk_progress(now_ms) * (t.phases - 1) * 0.999)
	if t.groups.size() > 1 or t.is_animate_always() or t.category != ThingType.Category.CREATURE:
		return t.phase_at(now_ms, 0)
	return 0


static func direction_from_offset(d: Vector2i, fallback: int) -> int:
	for i in DIR_OFFSETS.size():
		if DIR_OFFSETS[i] == Vector2i(signi(d.x), signi(d.y)):
			return i
	return fallback


## Health bar colour thresholds used by the Tibia client.
func health_color() -> Color:
	var h := health_percent
	if h > 92: return Color8(0, 188, 0)
	if h > 60: return Color8(80, 161, 80)
	if h > 30: return Color8(161, 161, 0)
	if h > 8: return Color8(160, 39, 39)
	if h > 3: return Color8(160, 0, 0)
	return Color8(79, 0, 0)
