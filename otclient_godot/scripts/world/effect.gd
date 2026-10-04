class_name Effect
extends Thing
## Magic effect played once on a tile.

var id := 0
var start_ms := 0


func is_effect() -> bool:
	return true


func duration_ms() -> int:
	if type == null or type.groups.is_empty():
		return 0
	return maxi(type.groups[0]["total"], 100)


func expired(now_ms: int) -> bool:
	return now_ms - start_ms >= duration_ms()
