class_name Missile
extends RefCounted
## Projectile flying between two positions (OTClient Missile).

var type: ThingType
var id := 0
var from := Vector3i.ZERO
var to := Vector3i.ZERO
var start_ms := 0
var duration_ms := 0


func setup(missile_id: int, from_pos: Vector3i, to_pos: Vector3i, now_ms: int) -> void:
	id = missile_id
	type = Assets.get_missile(missile_id)
	from = from_pos
	to = to_pos
	start_ms = now_ms
	var dist := Vector2(to.x - from.x, to.y - from.y).length()
	duration_ms = int(150 * sqrt(maxf(dist, 1.0)))


## Pattern for the flight direction (3x3 grid as in OTClient Missile::setDirection).
func pattern() -> Vector2i:
	var dx := signi(to.x - from.x)
	var dy := signi(to.y - from.y)
	return Vector2i(dx + 1, dy + 1)


func progress(now_ms: int) -> float:
	return clampf(float(now_ms - start_ms) / maxf(duration_ms, 1), 0.0, 1.0)


func expired(now_ms: int) -> bool:
	return now_ms - start_ms >= duration_ms
