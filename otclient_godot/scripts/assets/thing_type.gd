class_name ThingType
extends RefCounted
## One appearance (item, outfit, effect or missile) decoded from appearances.dat.

enum Category { ITEM, CREATURE, EFFECT, MISSILE }

# Flag bits (subset of OTClient ThingFlagAttr that the client uses).
const GROUND := 1 << 0
const GROUND_BORDER := 1 << 1
const ON_BOTTOM := 1 << 2
const ON_TOP := 1 << 3
const CONTAINER := 1 << 4
const STACKABLE := 1 << 5
const FORCE_USE := 1 << 6
const MULTI_USE := 1 << 7
const WRITABLE := 1 << 8
const WRITABLE_ONCE := 1 << 9
const FLUID_CONTAINER := 1 << 10
const SPLASH := 1 << 11
const NOT_WALKABLE := 1 << 12
const NOT_MOVEABLE := 1 << 13
const BLOCK_PROJECTILE := 1 << 14
const NOT_PATHABLE := 1 << 15
const PICKUPABLE := 1 << 16
const HANGABLE := 1 << 17
const HOOK_SOUTH := 1 << 18
const HOOK_EAST := 1 << 19
const ROTATEABLE := 1 << 20
const LIGHT := 1 << 21
const DONT_HIDE := 1 << 22
const TRANSLUCENT := 1 << 23
const LYING_CORPSE := 1 << 24
const ANIMATE_ALWAYS := 1 << 25
const FULL_GROUND := 1 << 26
const IGNORE_LOOK := 1 << 27
const USABLE := 1 << 28
const TOP_EFFECT := 1 << 29
const PODIUM := 1 << 30
const WEAR_OUT := 1 << 31
const CLOCK_EXPIRE := 1 << 32
const EXPIRE := 1 << 33
const EXPIRE_STOP := 1 << 34
const DECO_KIT := 1 << 35
const AMMO := 1 << 36
const CORPSE := 1 << 37
const NO_MOVE_ANIMATION := 1 << 38

var id := 0
var category := Category.ITEM
var name := ""
var description := ""
var flags := 0
var ground_speed := 0
var light_intensity := 0
var light_color := 0
var displacement := Vector2i.ZERO
var elevation := 0
var minimap_color := 0
var cloth_slot := 0
var classification := 0
var max_text_length := 0
var market_category := 0

var pattern_x := 1
var pattern_y := 1
var pattern_z := 1
var layers := 1
## Size in tiles (from the sprite sheet layout of the first sprite).
var size := Vector2i.ONE
var opaque := false
var sprite_ids := PackedInt64Array()
var phases := 1
## Frame groups: Array of {start: int, count: int, durations: PackedInt32Array, ...}
## Creatures: group 0 = idle, group 1 = moving. Phases are concatenated.
var groups: Array[Dictionary] = []


func has(flag: int) -> bool:
	return (flags & flag) != 0


func is_ground() -> bool: return has(GROUND)
func is_ground_border() -> bool: return has(GROUND_BORDER)
func is_on_bottom() -> bool: return has(ON_BOTTOM)
func is_on_top() -> bool: return has(ON_TOP)
func is_container() -> bool: return has(CONTAINER)
func is_stackable() -> bool: return has(STACKABLE)
func is_fluid_container() -> bool: return has(FLUID_CONTAINER)
func is_splash() -> bool: return has(SPLASH)
func is_not_walkable() -> bool: return has(NOT_WALKABLE)
func blocks_projectile() -> bool: return has(BLOCK_PROJECTILE)
func is_podium() -> bool: return has(PODIUM)
func is_full_ground() -> bool: return has(FULL_GROUND)
func is_dont_hide() -> bool: return has(DONT_HIDE)
func is_translucent() -> bool: return has(TRANSLUCENT)
func is_lying_corpse() -> bool: return has(LYING_CORPSE)
func is_hangable() -> bool: return has(HANGABLE)
func has_expire() -> bool: return has(CLOCK_EXPIRE) or has(EXPIRE) or has(EXPIRE_STOP)
func is_wear_out() -> bool: return has(WEAR_OUT)
func is_deco_kit() -> bool: return has(DECO_KIT)
func is_animate_always() -> bool: return has(ANIMATE_ALWAYS)


## Index into sprite_ids, same layout as OTClient's ThingType::getSpriteIndex.
func sprite_index(layer: int, x: int, y: int, z: int, phase: int) -> int:
	return ((((phase % phases) * pattern_z + z % pattern_z) * pattern_y + y % pattern_y) * pattern_x + x % pattern_x) * layers + layer % layers


func get_sprite_id(layer: int, x: int, y: int, z: int, phase: int) -> int:
	var i := sprite_index(layer, x, y, z, phase)
	return sprite_ids[i] if i < sprite_ids.size() else 0


## Animation phase for `time_ms` inside frame group `group` (falls back to group 0).
func phase_at(time_ms: int, group: int = 0) -> int:
	if groups.is_empty():
		return 0
	var g: Dictionary = groups[group] if group < groups.size() else groups[0]
	var count: int = g["count"]
	if count <= 1:
		return g["start"]
	var durations: PackedInt32Array = g["durations"]
	var total: int = g["total"]
	if total <= 0:
		return g["start"]
	var t := time_ms % total
	for i in count:
		t -= durations[i]
		if t < 0:
			return g["start"] + i
	return g["start"] + count - 1


func group_phase_count(group: int) -> int:
	if group < groups.size():
		return groups[group]["count"]
	return 1


func group_start(group: int) -> int:
	if group < groups.size():
		return groups[group]["start"]
	return 0
