extends Node
## Game session state and event hub (OTClient g_game + LocalPlayer). The UI
## listens to the signals below; ProtocolGame calls the process_* methods.

signal login_error(text: String)
signal login_advice(text: String)
signal login_wait(text: String, seconds: int)
signal game_started
signal game_ended(reason: String)
signal map_changed
signal stats_changed
signal inventory_changed(slot: int)
signal containers_changed
signal text_message(mode: int, text: String)
signal talk(name: String, level: int, mode: int, text: String, channel_id: int, pos: Vector3i)
signal channels_listed(channels: Array)
signal channel_opened(channel_id: int, name: String)
signal channel_closed(channel_id: int)
signal private_channel_opened(name: String)
signal death(death_type: int, penalty: int)
signal vip_changed

enum State { OFFLINE, CONNECTING, PENDING, ONLINE }

const SLOT_NAMES := ["", "head", "necklace", "backpack", "armor", "right", "left", "legs", "feet", "ring", "ammo", "purse"]

var state := State.OFFLINE
var protocol: ProtocolGame
var map := GameMap.new()
var local_player := Creature.new()
var character_name := ""
var world_name := ""
## Stats from 0xA0/0x9F/0xA2 (health, mana, level, experience, ...).
var player := {}
## Skills and combat stats from 0xA1.
var skills := {}
var inventory: Array = []           # slot -> Item or null
var containers := {}                # id -> {item, name, capacity, has_parent, items, size, first_index}
var vips := {}                      # id -> {name, online}
var features := {}                  # server-announced OTClient features
var attacking_id := 0
var following_id := 0
var world_time := Vector2i(12, 0)
var resources := {}
var ping_ms := -1
var _ping_sent_ms := 0
var _walk_lock_until := 0
var _queued_walk := -1
var _unknown_opcodes := {}


func _ready() -> void:
	protocol = ProtocolGame.new(self)
	inventory.resize(SLOT_NAMES.size())
	local_player.kind = Creature.Kind.PLAYER


func _process(_delta: float) -> void:
	protocol.poll()
	if state == State.OFFLINE:
		return
	var now := Time.get_ticks_msec()
	for c in map.creatures.values():
		var was_walking: bool = c.walking
		c.update(now)
		if was_walking and not c.walking and c == local_player and _queued_walk >= 0:
			var d := _queued_walk
			_queued_walk = -1
			walk(d)
	_expire(now)


func is_online() -> bool:
	return state == State.ONLINE


# --- session ------------------------------------------------------------------

func enter_game(character: Dictionary, session_key: String) -> void:
	_reset()
	character_name = character["name"]
	world_name = character["world"]
	local_player.name = character_name
	state = State.CONNECTING
	protocol.login(character["host"], character["port"], world_name, session_key, character_name)


func logout() -> void:
	if state == State.ONLINE:
		protocol.send_logout()
	else:
		protocol.disconnect_from()
		process_disconnect("")


func _reset() -> void:
	map.clear()
	local_player = Creature.new()
	local_player.kind = Creature.Kind.PLAYER
	player = {}
	skills = {}
	inventory.clear()
	inventory.resize(SLOT_NAMES.size())
	containers.clear()
	vips.clear()
	features.clear()
	attacking_id = 0
	following_id = 0
	_queued_walk = -1


# --- player actions -------------------------------------------------------------

## Walk one step (Creature.Dir). Steps requested during a step are queued.
func walk(dir: int) -> void:
	if state != State.ONLINE:
		return
	var now := Time.get_ticks_msec()
	if now < _walk_lock_until:
		return
	if local_player.walking:
		# Sent when the current step animation ends (see _process).
		_queued_walk = dir
		return
	var target := local_player.position + Vector3i(Creature.DIR_OFFSETS[dir].x, Creature.DIR_OFFSETS[dir].y, 0)
	var tile := map.get_tile(target)
	if tile and not tile.is_walkable():
		# Blocked locally: just turn, like the official client.
		if dir < 4 and local_player.direction != dir:
			turn(dir)
		return
	protocol.send_walk(dir)


func turn(dir: int) -> void:
	if state == State.ONLINE:
		local_player.turn(dir)
		protocol.send_turn(dir)


func stop_walk() -> void:
	_queued_walk = -1
	if state == State.ONLINE:
		protocol.send_stop()


func say(text: String) -> void:
	if state == State.ONLINE:
		protocol.send_say(text)


func look_at(pos: Vector3i) -> void:
	var tile := map.get_tile(pos)
	if tile == null:
		return
	var thing := tile.top_look_thing()
	if thing == null:
		return
	var id: int = (thing as Item).id if thing.is_item() else 0x63
	protocol.send_look(pos, id, tile.stack_pos_of(thing))


func use_at(pos: Vector3i) -> void:
	var tile := map.get_tile(pos)
	if tile == null:
		return
	var thing := tile.top_use_thing()
	if thing == null or not thing.is_item():
		return
	protocol.send_use_item(pos, (thing as Item).id, tile.stack_pos_of(thing), _free_container_index())


func attack(creature: Creature) -> void:
	if creature == null or creature == local_player:
		return
	if attacking_id == creature.id:
		attacking_id = 0
		protocol.send_cancel_attack_and_follow()
	else:
		attacking_id = creature.id
		following_id = 0
		protocol.send_attack(creature.id)


func follow(creature: Creature) -> void:
	if creature == null or creature == local_player:
		return
	following_id = creature.id
	attacking_id = 0
	protocol.send_follow(creature.id)


func _free_container_index() -> int:
	for i in 16:
		if not containers.has(i):
			return i
	return 15


## A* over known walkable tiles on one floor; returns Creature.Dir steps
## (OTClient Map::findPath, simplified). Empty when no path is found.
func find_path(from: Vector3i, to: Vector3i, max_nodes: int = 2500) -> Array:
	if from.z != to.z or from == to:
		return []
	var goal := map.get_tile(to)
	if goal == null or not goal.is_walkable():
		return []
	var open := {from: 0}
	var g := {from: 0}
	var came := {}
	var closed := {}
	var expanded := 0
	while not open.is_empty() and expanded < max_nodes:
		var cur: Vector3i = open.keys()[0]
		var best: int = open[cur]
		for k in open:
			if open[k] < best:
				best = open[k]
				cur = k
		open.erase(cur)
		if cur == to:
			var dirs: Array = []
			while came.has(cur):
				var prev: Vector3i = came[cur]
				dirs.push_front(Creature.direction_from_offset(Vector2i(cur.x - prev.x, cur.y - prev.y), 0))
				cur = prev
			return dirs.slice(0, 127)
		closed[cur] = true
		expanded += 1
		for d in 8:
			var off: Vector2i = Creature.DIR_OFFSETS[d]
			var nxt := Vector3i(cur.x + off.x, cur.y + off.y, cur.z)
			if closed.has(nxt):
				continue
			var tile := map.get_tile(nxt)
			if tile == null or (not tile.is_walkable() and nxt != to):
				continue
			var cost: int = g[cur] + (30 if d >= 4 else 10)
			if not g.has(nxt) or cost < g[nxt]:
				g[nxt] = cost
				came[nxt] = cur
				var h := 10 * maxi(absi(to.x - nxt.x), absi(to.y - nxt.y))
				open[nxt] = cost + h
	return []


## Step duration in ms (OTClient Creature::getStepDuration).
func step_duration(c: Creature, ground_speed: int, diagonal: bool) -> int:
	if c.speed < 1:
		return 0
	if ground_speed <= 0:
		ground_speed = 150
	var step_speed := float(c.speed)
	if protocol.speed_a != 0.0 and c.speed > -protocol.speed_b:
		step_speed = maxf(1.0, floorf(protocol.speed_a * log(c.speed + protocol.speed_b) + protocol.speed_c + 0.5))
	var duration := int(floor(1000.0 * ground_speed / step_speed))
	var beat := maxi(protocol.server_beat, 1)
	duration = ((duration + beat - 1) / beat) * beat
	if diagonal:
		duration *= 3 if c == local_player else 2
	return duration


# --- events from ProtocolGame ------------------------------------------------------

func process_login(player_id: int) -> void:
	local_player.id = player_id
	map.creatures[player_id] = local_player


func process_pending_game() -> void:
	state = State.PENDING


func process_enter_game() -> void:
	pass


func process_game_start() -> void:
	state = State.ONLINE
	game_started.emit()


func process_login_error(text: String) -> void:
	login_error.emit(text)
	protocol.disconnect_from()


func process_login_advice(text: String) -> void:
	login_advice.emit(text)


func process_login_wait(text: String, seconds: int) -> void:
	login_wait.emit(text, seconds)
	protocol.disconnect_from()


func process_session_end(reason: int) -> void:
	protocol.disconnect_from()
	process_disconnect("Session ended (reason %d)." % reason)


func process_disconnect(reason: String) -> void:
	var was := state
	state = State.OFFLINE
	if was == State.ONLINE or was == State.PENDING:
		game_ended.emit(reason)
	elif was == State.CONNECTING and not reason.is_empty():
		login_error.emit(reason)


func process_ping_back() -> void:
	if _ping_sent_ms > 0:
		ping_ms = Time.get_ticks_msec() - _ping_sent_ms
		_ping_sent_ms = 0


func process_unknown_opcode(opcode: int, remaining: int) -> void:
	if not _unknown_opcodes.has(opcode):
		_unknown_opcodes[opcode] = true
		push_warning("Game: unsupported opcode 0x%02X, skipped %d bytes" % [opcode, remaining])


func process_extended_opcode(_opcode: int, _buffer: String) -> void:
	pass


func process_map_description(pos: Vector3i, _old: Vector3i) -> void:
	if local_player.position != pos and local_player.position.x < 0:
		local_player.position = pos
	map_changed.emit()


func process_map_changed() -> void:
	map_changed.emit()


func process_creature_moved(c: Creature, old_pos: Vector3i, new_pos: Vector3i) -> void:
	var d := new_pos - old_pos
	if d.z == 0 and absi(d.x) <= 1 and absi(d.y) <= 1 and (d.x != 0 or d.y != 0):
		var from_tile := map.get_tile(old_pos)
		var to_tile := map.get_tile(new_pos)
		var gs := to_tile.ground_speed() if to_tile else (from_tile.ground_speed() if from_tile else 150)
		c.walk(old_pos, step_duration(c, gs, d.x != 0 and d.y != 0), Time.get_ticks_msec())
	else:
		c.stop_walk()
	map_changed.emit()


func process_creature_changed(_c: Creature) -> void:
	pass


func process_walk_cancel(dir: int) -> void:
	_queued_walk = -1
	local_player.stop_walk()
	local_player.turn(dir)


func process_walk_wait(ms: int) -> void:
	_walk_lock_until = Time.get_ticks_msec() + ms


func process_effect(effect_id: int, pos: Vector3i) -> void:
	var t := Assets.get_effect(effect_id)
	if t == null:
		return
	var e := Effect.new()
	e.id = effect_id
	e.type = t
	e.start_ms = Time.get_ticks_msec()
	map.add_effect(e, pos)


func process_missile(missile_id: int, from: Vector3i, to: Vector3i) -> void:
	if Assets.get_missile(missile_id) == null:
		return
	var m := Missile.new()
	m.setup(missile_id, from, to, Time.get_ticks_msec())
	map.missiles.append(m)


func process_animated_text(text: String, color8: int, pos: Vector3i) -> void:
	map.animated_texts.append({"text": text, "color": color_from_8bit(color8), "pos": pos, "start": Time.get_ticks_msec()})


func process_text_message(mode: int, text: String) -> void:
	text_message.emit(mode, text)


func process_talk(name: String, level: int, mode: int, text: String, channel_id: int, pos: Vector3i) -> void:
	if pos.x >= 0:
		var duration := maxi(3000, 3000 + text.length() * 75)
		map.static_texts.append({"name": name, "mode": mode, "text": text, "pos": pos, "start": Time.get_ticks_msec(), "duration": duration})
	talk.emit(name, level, mode, text, channel_id, pos)


func process_stats_changed() -> void:
	stats_changed.emit()


func process_death(death_type: int, penalty: int) -> void:
	death.emit(death_type, penalty)


func process_inventory_change(slot: int, item: Item) -> void:
	if slot >= 0 and slot < inventory.size():
		inventory[slot] = item
	inventory_changed.emit(slot)


func process_open_container(cid: int, item: Item, cname: String, capacity: int, has_parent: bool, items: Array[Item], size: int, first_index: int) -> void:
	containers[cid] = {"item": item, "name": cname, "capacity": capacity, "has_parent": has_parent, "items": items, "size": size, "first_index": first_index}
	containers_changed.emit()


func process_close_container(cid: int) -> void:
	containers.erase(cid)
	containers_changed.emit()


func process_container_add_item(cid: int, slot: int, item: Item) -> void:
	if containers.has(cid):
		var c: Dictionary = containers[cid]
		var items: Array[Item] = c["items"]
		var idx := clampi(slot - int(c["first_index"]), 0, items.size())
		items.insert(idx, item)
		if items.size() > int(c["capacity"]):
			items.resize(int(c["capacity"]))
		c["size"] = int(c["size"]) + 1
		containers_changed.emit()


func process_container_update_item(cid: int, slot: int, item: Item) -> void:
	if containers.has(cid):
		var items: Array[Item] = containers[cid]["items"]
		var idx := slot - int(containers[cid]["first_index"])
		if idx >= 0 and idx < items.size():
			items[idx] = item
		containers_changed.emit()


func process_container_remove_item(cid: int, slot: int, last_item: Item) -> void:
	if containers.has(cid):
		var c: Dictionary = containers[cid]
		var items: Array[Item] = c["items"]
		var idx := slot - int(c["first_index"])
		if idx >= 0 and idx < items.size():
			items.remove_at(idx)
		if last_item:
			items.append(last_item)
		c["size"] = maxi(0, int(c["size"]) - 1)
		containers_changed.emit()


func process_channel_list(channels: Array) -> void:
	channels_listed.emit(channels)


func process_open_channel(cid: int, cname: String) -> void:
	channel_opened.emit(cid, cname)


func process_open_private_channel(pname: String) -> void:
	private_channel_opened.emit(pname)


func process_close_channel(cid: int) -> void:
	channel_closed.emit(cid)


func process_attack_cancel(_seq: int) -> void:
	attacking_id = 0
	following_id = 0


func process_cooldown(_kind: String, _id: int, _ms: int) -> void:
	pass


func process_vip(vid: int, vname: String, status: int) -> void:
	vips[vid] = {"name": vname, "online": status == 1}
	vip_changed.emit()


func process_vip_state(vid: int, status: int) -> void:
	if vips.has(vid):
		vips[vid]["online"] = status == 1
		vip_changed.emit()


func process_resource_balance(rtype: int, value: int) -> void:
	resources[rtype] = value


func process_world_time(hour: int, minute: int) -> void:
	world_time = Vector2i(hour, minute)


# --- helpers ---------------------------------------------------------------------

func _expire(now: int) -> void:
	for tile in map.tiles.values():
		if tile.effects.is_empty():
			continue
		for i in range(tile.effects.size() - 1, -1, -1):
			if tile.effects[i].expired(now):
				tile.effects.remove_at(i)
	for i in range(map.missiles.size() - 1, -1, -1):
		if map.missiles[i].expired(now):
			map.missiles.remove_at(i)
	for i in range(map.animated_texts.size() - 1, -1, -1):
		if now - int(map.animated_texts[i]["start"]) > 1000:
			map.animated_texts.remove_at(i)
	for i in range(map.static_texts.size() - 1, -1, -1):
		if now - int(map.static_texts[i]["start"]) > int(map.static_texts[i]["duration"]):
			map.static_texts.remove_at(i)


## Tibia 8-bit colour (6x6x6 cube) used for light and animated texts.
static func color_from_8bit(c: int) -> Color:
	if c >= 216 or c < 0:
		return Color.BLACK
	return Color8((c / 36) % 6 * 51, (c / 6) % 6 * 51, c % 6 * 51)
