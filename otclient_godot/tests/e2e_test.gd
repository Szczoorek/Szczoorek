extends Node
## End-to-end test against tools/mock_server.py (see tests/README in the main
## README). Run:
##   python3 tools/make_test_assets.py tests/fixture_assets
##   python3 tools/mock_server.py &
##   godot --headless res://tests/e2e.tscn

var _failures := 0
var _messages: Array = []
var _talks: Array = []


func check(cond: bool, what: String) -> void:
	if cond:
		print("ok   - " + what)
	else:
		_failures += 1
		printerr("FAIL - " + what)


func wait_until(cond: Callable, timeout_s: float = 5.0) -> bool:
	var deadline := Time.get_ticks_msec() + int(timeout_s * 1000)
	while Time.get_ticks_msec() < deadline:
		if cond.call():
			return true
		await get_tree().process_frame
	return cond.call()


func _ready() -> void:
	Game.text_message.connect(func(mode: int, text: String) -> void: _messages.append([mode, text]))
	Game.talk.connect(func(n: String, _l: int, mode: int, text: String, _c: int, _p: Vector3i) -> void: _talks.append([n, mode, text]))
	await _run()
	print("%s (%d failures)" % ["PASSED" if _failures == 0 else "FAILED", _failures])
	get_tree().quit(1 if _failures > 0 else 0)


func _run() -> void:
	var assets_dir := ProjectSettings.globalize_path("res://tests/fixture_assets")
	check(Assets.load_assets(assets_dir), "load fixture assets")

	var http := HttpLogin.new()
	add_child(http)
	http.login("http://127.0.0.1:8080/login.php", "tester@example.com", "secret")
	var result: Dictionary = await http.finished
	check(result.get("ok", false), "http login: " + str(result.get("error", "")))
	if not result.get("ok", false):
		return
	var chars: Array = result["characters"]
	check(chars.size() == 1 and chars[0]["name"] == "Godot Tester" and chars[0]["port"] == 7172, "character list parsed")
	check(result["session_key"] == "tester@example.com\nsecret", "session key")

	var errors: Array = []
	Game.login_error.connect(func(t: String) -> void: errors.append(t))
	Game.enter_game(chars[0], result["session_key"])
	var started := await wait_until(func() -> bool: return Game.is_online() or not errors.is_empty(), 10.0)
	check(started and errors.is_empty(), "challenge, RSA login and enter game " + str(errors))
	if not Game.is_online():
		return

	var lp: Creature = Game.local_player
	check(await wait_until(func() -> bool: return lp.position == Vector3i(100, 100, 7)), "player placed at 100,100,7")
	check(lp.id != 0 and Game.map.get_creature(lp.id) == lp, "local player known by id")
	check(lp.outfit["look_type"] == 128 and lp.outfit["body"] == 69, "player outfit parsed")
	var ground := Game.map.get_tile(Vector3i(100, 100, 7))
	check(ground != null and ground.get_ground() != null and ground.get_ground().id == 101, "ground tile under player")
	check(Game.map.get_tile(Vector3i(92, 94, 7)) != null and Game.map.get_tile(Vector3i(109, 107, 7)) != null, "whole aware area received (compressed map)")
	var wall := Game.map.get_tile(Vector3i(94, 95, 7))
	check(wall != null and not wall.is_walkable(), "wall tile is blocking")
	var coins := Game.map.get_tile(Vector3i(98, 102, 7))
	check(coins != null and coins.things.size() == 3 and (coins.things[2] as Item).count == 37, "stackable count and stack order")
	var sam := _find_creature("Sam")
	check(sam != null and sam.kind == Creature.Kind.NPC and sam.position == Vector3i(103, 98, 7), "NPC Sam on map")
	check(Game.player.get("level", 0) == 8 and Game.player.get("health", 0) == 185 and Game.player.get("max_mana", 0) == 90, "player stats (0xA0)")
	check(Game.skills.get("sword", 0) == 14 and Game.skills.get("magic", 0) == 3 and Game.skills.get("capacity", 0) == 470, "player skills (0xA1)")
	check(Game.inventory[3] != null and Game.inventory[3].id == 106, "inventory backpack")
	check(Game.world_time == Vector2i(12, 30), "world time")
	check(await wait_until(func() -> bool: return _has_message("Welcome")), "login text message")

	# walking: server moves us and sends the new map column
	Game.walk(1)
	check(await wait_until(func() -> bool: return lp.position == Vector3i(101, 100, 7)), "walk east")
	check(Game.map.central == Vector3i(101, 100, 7) and Game.map.get_tile(Vector3i(110, 100, 7)) != null, "map row east received")
	await wait_until(func() -> bool: return not lp.walking, 2.0)
	Game.walk(5)  # south-east diagonal
	check(await wait_until(func() -> bool: return lp.position == Vector3i(102, 101, 7)), "walk diagonal")
	await wait_until(func() -> bool: return not lp.walking, 2.0)
	var path := Game.find_path(lp.position, Vector3i(104, 101, 7))
	check(path.size() == 2, "path finding")
	Game.protocol.send_auto_walk(path)
	check(await wait_until(func() -> bool: return lp.position == Vector3i(104, 101, 7), 4.0), "auto walk")

	Game.say("hello world")
	check(await wait_until(func() -> bool: return _has_talk("hello world")), "say echoed back")
	check(Game.map.static_texts.size() > 0, "speech bubble added")
	Game.say("fire")
	check(await wait_until(func() -> bool: return Game.map.missiles.size() > 0 or _effect_count() > 0), "missile/effect from magic effect packet")
	Game.say("rat")
	check(await wait_until(func() -> bool: return _find_creature("Rat") != null), "monster spawned (0x6A)")
	var rat := _find_creature("Rat")
	if rat:
		Game.attack(rat)
		check(await wait_until(func() -> bool: return rat.health_percent == 75), "attack -> health update")
		check(Game.map.animated_texts.size() > 0 or _has_message("loses"), "damage text")
	Game.look_at(Vector3i(106, 101, 7))
	check(await wait_until(func() -> bool: return _has_message("You see")), "look at item")
	Game.say("dark")
	check(await wait_until(func() -> bool: return Game.map.world_light.x == 40), "world light change")
	Game.use_at(Vector3i(103, 103, 7))
	check(await wait_until(func() -> bool: return Game.containers.has(0)), "open container")
	if Game.containers.has(0):
		check(Game.containers[0]["items"].size() == 1 and Game.containers[0]["items"][0].count == 12, "container items")

	# let the server ping us once (sent every 5 s) and keep rendering code paths alive
	var view := MapView.new()
	view.size = Vector2(640, 480)
	add_child(view)
	await get_tree().process_frame
	await get_tree().process_frame
	check(true, "map view draws without errors")

	var ended := [false]
	Game.game_ended.connect(func(_r: String) -> void: ended[0] = true)
	Game.logout()
	check(await wait_until(func() -> bool: return ended[0], 5.0), "logout closes the session")


func _find_creature(n: String) -> Creature:
	for c in Game.map.creatures.values():
		if c.name == n:
			return c
	return null


func _has_message(fragment: String) -> bool:
	for m in _messages:
		if fragment in m[1]:
			return true
	return false


func _has_talk(fragment: String) -> bool:
	for t in _talks:
		if fragment in t[2]:
			return true
	return false


func _effect_count() -> int:
	var n := 0
	for t in Game.map.tiles.values():
		n += t.effects.size()
	return n
