class_name ProtocolGame
extends RefCounted
## Tibia 15.25 game protocol: login handshake, packet parsing and client
## requests. Port of OTClient ProtocolGame (protocolgame*.cpp) restricted to
## the features of client 1525. World changes go to `game.map`; everything
## else is reported to `game` through its process_* methods.

# Server opcodes (OTClient Proto::GameServerOpcodes)
const S_PENDING := 0x0A
const S_GM_ACTIONS := 0x0B
const S_ENTER_GAME := 0x0F
const S_UPDATE_NEEDED := 0x11
const S_LOGIN_ERROR := 0x14
const S_LOGIN_ADVICE := 0x15
const S_LOGIN_WAIT := 0x16
const S_LOGIN_SUCCESS := 0x17
const S_SESSION_END := 0x18
const S_STORE_BUTTON_INDICATORS := 0x19
const S_BUG_REPORT := 0x1A
const S_PING_BACK := 0x1D
const S_PING := 0x1E
const S_CHALLENGE := 0x1F
const S_DEATH := 0x28
const S_EXTENDED_OPCODE := 0x32
const S_CHANGE_AWARE_RANGE := 0x33
const S_CREATURE_TYPING := 0x38
const S_FEATURES := 0x43
const S_FLOOR_DESCRIPTION := 0x4B
const S_CLIENT_CHECK := 0x63
const S_FULL_MAP := 0x64
const S_MAP_TOP_ROW := 0x65
const S_MAP_RIGHT_ROW := 0x66
const S_MAP_BOTTOM_ROW := 0x67
const S_MAP_LEFT_ROW := 0x68
const S_UPDATE_TILE := 0x69
const S_CREATE_ON_MAP := 0x6A
const S_CHANGE_ON_MAP := 0x6B
const S_DELETE_ON_MAP := 0x6C
const S_MOVE_CREATURE := 0x6D
const S_OPEN_CONTAINER := 0x6E
const S_CLOSE_CONTAINER := 0x6F
const S_CREATE_CONTAINER := 0x70
const S_CHANGE_IN_CONTAINER := 0x71
const S_DELETE_IN_CONTAINER := 0x72
const S_SET_INVENTORY := 0x78
const S_DELETE_INVENTORY := 0x79
const S_AMBIENT := 0x82
const S_GRAPHICAL_EFFECT := 0x83
const S_REMOVE_EFFECT := 0x84
const S_ANTHEM := 0x85
const S_CREATURE_DATA := 0x8B
const S_CREATURE_HEALTH := 0x8C
const S_CREATURE_LIGHT := 0x8D
const S_CREATURE_OUTFIT := 0x8E
const S_CREATURE_SPEED := 0x8F
const S_CREATURE_SKULL := 0x90
const S_CREATURE_PARTY := 0x91
const S_CREATURE_UNPASS := 0x92
const S_CREATURE_MARKS := 0x93
const S_CREATURE_TYPE := 0x95
const S_GAME_NEWS := 0x98
const S_BLESSINGS := 0x9C
const S_PREMIUM_TRIGGER := 0x9E
const S_PLAYER_DATA_BASIC := 0x9F
const S_PLAYER_DATA := 0xA0
const S_PLAYER_SKILLS := 0xA1
const S_PLAYER_STATE := 0xA2
const S_CLEAR_TARGET := 0xA3
const S_SPELL_DELAY := 0xA4
const S_SPELL_GROUP_DELAY := 0xA5
const S_MULTI_USE_DELAY := 0xA6
const S_PLAYER_MODES := 0xA7
const S_SET_STORE_DEEP_LINK := 0xA8
const S_RESTING_AREA := 0xA9
const S_TALK := 0xAA
const S_CHANNELS := 0xAB
const S_OPEN_CHANNEL := 0xAC
const S_OPEN_PRIVATE_CHANNEL := 0xAD
const S_OPEN_OWN_CHANNEL := 0xB2
const S_CLOSE_CHANNEL := 0xB3
const S_TEXT_MESSAGE := 0xB4
const S_CANCEL_WALK := 0xB5
const S_WALK_WAIT := 0xB6
const S_UNJUSTIFIED_STATS := 0xB7
const S_PVP_SITUATIONS := 0xB8
const S_FLOOR_CHANGE_UP := 0xBE
const S_FLOOR_CHANGE_DOWN := 0xBF
const S_LOOT_CONTAINERS := 0xC0
const S_MONK_DATA := 0xC1
const S_EXIVA_RESTRICTIONS := 0xCA
const S_ITEMS_PRICE := 0xCD
const S_VIP_ADD := 0xD2
const S_VIP_STATE := 0xD3
const S_VIP_GROUPS := 0xD4
const S_TUTORIAL_HINT := 0xDC
const S_COIN_BALANCE := 0xDF
const S_RESOURCE_BALANCE := 0xEE
const S_WORLD_TIME := 0xEF
const S_COIN_BALANCE_UPDATING := 0xF2
const S_PLAYER_INVENTORY := 0xF5

# Client opcodes (OTClient Proto::ClientOpcodes)
const C_PENDING_GAME := 0x0A
const C_ENTER_GAME := 0x0F
const C_LEAVE_GAME := 0x14
const C_PING := 0x1D
const C_PING_BACK := 0x1E
const C_AUTO_WALK := 0x64
const C_WALK := [0x65, 0x66, 0x67, 0x68, 0x6A, 0x6B, 0x6C, 0x6D]  # by Creature.Dir
const C_STOP := 0x69
const C_TURN := [0x6F, 0x70, 0x71, 0x72]
const C_MOVE := 0x78
const C_USE_ITEM := 0x82
const C_USE_ITEM_WITH := 0x83
const C_CLOSE_CONTAINER := 0x87
const C_UP_CONTAINER := 0x88
const C_LOOK := 0x8C
const C_TALK := 0x96
const C_REQUEST_CHANNELS := 0x97
const C_JOIN_CHANNEL := 0x98
const C_LEAVE_CHANNEL := 0x99
const C_CHANGE_FIGHT_MODES := 0xA0
const C_ATTACK := 0xA1
const C_FOLLOW := 0xA2
const C_CANCEL_ATTACK_AND_FOLLOW := 0xBE

# Creature ids in thing lists
const UNKNOWN_CREATURE := 0x61
const OUTDATED_CREATURE := 0x62
const CREATURE_TURN := 0x63

# Server message modes (Tibia >= 10.55, OTClient buildMessageModesMap)
enum Mode {
	NONE = 0, SAY = 1, WHISPER = 2, YELL = 3, PRIVATE_FROM = 4, PRIVATE_TO = 5,
	CHANNEL_MANAGEMENT = 6, CHANNEL = 7, CHANNEL_HIGHLIGHT = 8, SPELL = 9,
	NPC_FROM_START_BLOCK = 10, NPC_FROM = 11, NPC_TO = 12, GM_BROADCAST = 13,
	GM_CHANNEL = 14, GM_PRIVATE_FROM = 15, GM_PRIVATE_TO = 16, LOGIN = 17,
	WARNING = 18, GAME = 19, GAME_HIGHLIGHT = 20, FAILURE = 21, LOOK = 22,
	DAMAGE_DEALT = 23, DAMAGE_RECEIVED = 24, HEAL = 25, EXP = 26,
	DAMAGE_OTHERS = 27, HEAL_OTHERS = 28, EXP_OTHERS = 29, STATUS = 30,
	LOOT = 31, TRADE_NPC = 32, GUILD = 33, PARTY_MANAGEMENT = 34, PARTY = 35,
	BARK_LOW = 36, BARK_LOUD = 37, REPORT = 38, HOTKEY_USE = 39,
	TUTORIAL_HINT = 40, THANKYOU = 41, MARKET = 42, MANA = 43, BEYOND_LAST = 44,
	ATTENTION = 48, BOOSTED_CREATURE = 49, OFFLINE_TRAINING = 50,
	TRANSACTION = 51, POTION = 52,
}

var game  # Game autoload (untyped to avoid a cyclic class dependency)
var connection := Connection.new()
var rsa: Rsa

var _world_name := ""
var _session_key := ""
var _character_name := ""
var _first_recv := true
var _game_initialized := false
var _map_known := false
var _attack_seq := 0
var speed_a := 0.0
var speed_b := 0.0
var speed_c := 0.0
var server_beat := 50


func _init(game_node) -> void:
	game = game_node
	connection.connected.connect(_on_connected)
	connection.packet.connect(_on_packet)
	connection.disconnected.connect(func(reason: String) -> void: game.process_disconnect(reason))


func login(host: String, port: int, world_name: String, session_key: String, character_name: String) -> void:
	_world_name = world_name
	_session_key = session_key
	_character_name = character_name
	_first_recv = true
	_game_initialized = false
	_map_known = false
	if rsa == null:
		rsa = Rsa.new(ClientConfig.rsa_modulus, ClientConfig.rsa_exponent)
	connection.connect_to(host, port)


func disconnect_from() -> void:
	connection.disconnect_from("")


func poll() -> void:
	connection.poll()


func _on_connected() -> void:
	# Tibia >= 12.00: the world name prelude lets the server route the session.
	connection.send_raw(OutputMessage.latin1(_world_name + "\n"))
	# 15.x uses a server challenge, so the login packet waits for 0x1F.


func _on_packet(data: PackedByteArray) -> void:
	var msg := InputMessage.new(data)
	parse_message(msg)


# ---------------------------------------------------------------------------
# Sending
# ---------------------------------------------------------------------------

func _send(out: OutputMessage) -> void:
	connection.send(out.data)


func send_login_packet(challenge_timestamp: int, challenge_random: int) -> void:
	var msg := OutputMessage.new()
	msg.add_u8(C_PENDING_GAME)
	msg.add_u16(ClientConfig.OS_ID)
	msg.add_u16(ClientConfig.PROTOCOL_VERSION)
	msg.add_u32(ClientConfig.CLIENT_VERSION)
	msg.add_string(str(ClientConfig.CLIENT_VERSION))
	msg.add_string(Assets.asset_identifier)
	msg.add_u8(0)  # preview state
	var offset := msg.size()
	msg.add_u8(0)  # first RSA byte must be 0
	connection.xtea_key = Xtea.generate_key()
	for k in connection.xtea_key:
		msg.add_u32(k)
	msg.add_u8(0)  # is gamemaster
	msg.add_string(_session_key)
	msg.add_string(_character_name)
	msg.add_u32(challenge_timestamp)
	msg.add_u8(challenge_random)
	var padding := rsa.byte_size - (msg.size() - offset)
	if padding < 0:
		game.process_login_error("Login data is too long for the RSA block.")
		connection.disconnect_from("")
		return
	msg.add_padding(padding)
	rsa.encrypt_block(msg.data, offset)
	_send(msg)
	connection.xtea_enabled = true


func send_enter_game() -> void:
	_send(OutputMessage.new().add_u8(C_ENTER_GAME))


func send_logout() -> void:
	_send(OutputMessage.new().add_u8(C_LEAVE_GAME))


func send_ping() -> void:
	_send(OutputMessage.new().add_u8(C_PING))


func send_ping_back() -> void:
	_send(OutputMessage.new().add_u8(C_PING_BACK))


func send_walk(dir: int) -> void:
	_send(OutputMessage.new().add_u8(C_WALK[dir]))


func send_auto_walk(dirs: Array) -> void:
	# Auto-walk direction bytes: 1 E, 2 NE, 3 N, 4 NW, 5 W, 6 SW, 7 S, 8 SE.
	const BYTES := {0: 3, 1: 1, 2: 7, 3: 5, 4: 2, 5: 8, 6: 6, 7: 4}
	var msg := OutputMessage.new().add_u8(C_AUTO_WALK).add_u8(dirs.size())
	for d in dirs:
		msg.add_u8(BYTES[d])
	_send(msg)


func send_stop() -> void:
	_send(OutputMessage.new().add_u8(C_STOP))


func send_turn(dir: int) -> void:
	_send(OutputMessage.new().add_u8(C_TURN[dir % 4]))


func send_say(text: String, mode: int = Mode.SAY) -> void:
	if text.is_empty() or text.length() > 255:
		return
	_send(OutputMessage.new().add_u8(C_TALK).add_u8(mode).add_string(text))


func send_channel_message(channel_id: int, text: String) -> void:
	if text.is_empty() or text.length() > 255:
		return
	_send(OutputMessage.new().add_u8(C_TALK).add_u8(Mode.CHANNEL).add_u16(channel_id).add_string(text))


func send_private_message(receiver: String, text: String) -> void:
	if text.is_empty() or text.length() > 255:
		return
	_send(OutputMessage.new().add_u8(C_TALK).add_u8(Mode.PRIVATE_TO).add_string(receiver).add_string(text))


func send_request_channels() -> void:
	_send(OutputMessage.new().add_u8(C_REQUEST_CHANNELS))


func send_join_channel(channel_id: int) -> void:
	_send(OutputMessage.new().add_u8(C_JOIN_CHANNEL).add_u16(channel_id))


func send_leave_channel(channel_id: int) -> void:
	_send(OutputMessage.new().add_u8(C_LEAVE_CHANNEL).add_u16(channel_id))


func send_look(pos: Vector3i, item_id: int, stack_pos: int) -> void:
	_send(OutputMessage.new().add_u8(C_LOOK).add_position(pos).add_u16(item_id).add_u8(stack_pos))


func send_use_item(pos: Vector3i, item_id: int, stack_pos: int, index: int) -> void:
	_send(OutputMessage.new().add_u8(C_USE_ITEM).add_position(pos).add_u16(item_id).add_u8(stack_pos).add_u8(index))


func send_move(from: Vector3i, item_id: int, stack_pos: int, to: Vector3i, count: int) -> void:
	_send(OutputMessage.new().add_u8(C_MOVE).add_position(from).add_u16(item_id).add_u8(stack_pos).add_position(to).add_u8(count))


func send_close_container(container_id: int) -> void:
	_send(OutputMessage.new().add_u8(C_CLOSE_CONTAINER).add_u8(container_id))


func send_up_container(container_id: int) -> void:
	_send(OutputMessage.new().add_u8(C_UP_CONTAINER).add_u8(container_id))


func send_attack(creature_id: int) -> void:
	_attack_seq += 1
	_send(OutputMessage.new().add_u8(C_ATTACK).add_u32(creature_id).add_u32(_attack_seq))


func send_follow(creature_id: int) -> void:
	_attack_seq += 1
	_send(OutputMessage.new().add_u8(C_FOLLOW).add_u32(creature_id).add_u32(_attack_seq))


func send_cancel_attack_and_follow() -> void:
	_send(OutputMessage.new().add_u8(C_CANCEL_ATTACK_AND_FOLLOW))


## 15.25 ("tactics without fight mode"): chase, secure, pvp mode only.
func send_change_fight_modes(chase: int, safe: bool, pvp: int) -> void:
	_send(OutputMessage.new().add_u8(C_CHANGE_FIGHT_MODES).add_u8(chase).add_u8(1 if safe else 0).add_u8(pvp))


# ---------------------------------------------------------------------------
# Parsing
# ---------------------------------------------------------------------------

func parse_message(msg: InputMessage) -> void:
	while not msg.eof():
		var opcode := msg.get_u8()
		var handled := _parse_opcode(opcode, msg)
		if msg.overflow:
			push_warning("ProtocolGame: opcode 0x%02X read past the packet end" % opcode)
			return
		if not handled:
			# The protocol has no per-message length, so an unsupported opcode
			# makes the rest of this packet unreadable. Skip it; the next
			# packet starts cleanly.
			game.process_unknown_opcode(opcode, msg.unread_size())
			return


func _parse_opcode(opcode: int, msg: InputMessage) -> bool:
	match opcode:
		S_PENDING:
			game.process_pending_game()
			send_enter_game()
		S_GM_ACTIONS:
			msg.get_string()  # secondary connection identifier (>= 12.00)
		S_ENTER_GAME:
			game.process_enter_game()
			if not _game_initialized:
				_game_initialized = true
				game.process_game_start()
		S_UPDATE_NEEDED:
			game.process_login_error("Client needs update (signature %s)." % msg.get_string())
		S_LOGIN_ERROR:
			var error := msg.get_string()
			if msg.unread_size() > 0:
				msg.get_u8()  # reason (>= 15.23)
			game.process_login_error(error)
		S_LOGIN_ADVICE:
			game.process_login_advice(msg.get_string())
		S_LOGIN_WAIT:
			var text := msg.get_string()
			game.process_login_wait(text, msg.get_u8())
		S_LOGIN_SUCCESS:
			_parse_login(msg)
		S_SESSION_END:
			game.process_session_end(msg.get_u8())
		S_STORE_BUTTON_INDICATORS:
			msg.skip(2)
		S_BUG_REPORT:
			msg.get_u8()
		S_PING_BACK:
			# OTClient: with GameClientPing, 0x1D is the server ping we must answer.
			send_ping_back()
		S_PING:
			game.process_ping_back()
		S_CHALLENGE:
			var ts := msg.get_u32()
			var rnd := msg.get_u8()
			if msg.unread_size() == 1:
				msg.skip(1)
			send_login_packet(ts, rnd)
		S_DEATH:
			var death_type := msg.get_u8()
			var penalty := msg.get_u8() if death_type == 0 else 100
			msg.get_u8()  # can use death redemption
			game.process_death(death_type, penalty)
		S_EXTENDED_OPCODE:
			var ext := msg.get_u8()
			var buffer := msg.get_string()
			if ext == 2:
				game.process_ping_back()
			else:
				game.process_extended_opcode(ext, buffer)
		S_CHANGE_AWARE_RANGE:
			game.map.set_aware_range(msg.get_u8(), msg.get_u8())
		S_CREATURE_TYPING:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var typing := msg.get_u8() != 0
			if c:
				c.typing = typing
		S_FEATURES:
			var count := msg.get_u16()
			for i in count:
				game.features[msg.get_u8()] = msg.get_u8() != 0
		S_FLOOR_DESCRIPTION:
			_parse_floor_description(msg)
		S_CLIENT_CHECK:
			msg.skip(msg.get_u32())
		S_FULL_MAP:
			_parse_map_description(msg)
		S_MAP_TOP_ROW:
			_parse_map_move(msg, Vector2i(0, -1))
		S_MAP_RIGHT_ROW:
			_parse_map_move(msg, Vector2i(1, 0))
		S_MAP_BOTTOM_ROW:
			_parse_map_move(msg, Vector2i(0, 1))
		S_MAP_LEFT_ROW:
			_parse_map_move(msg, Vector2i(-1, 0))
		S_UPDATE_TILE:
			_set_tile_description(msg, msg.get_position())
		S_CREATE_ON_MAP:
			var pos := msg.get_position()
			var stack_pos := msg.get_u8()
			var thing := _get_thing(msg)
			game.map.add_thing(thing, pos, stack_pos)
			_after_creature_placed(thing)
		S_CHANGE_ON_MAP:
			_parse_tile_transform(msg)
		S_DELETE_ON_MAP:
			var thing := _get_mapped_thing(msg)
			if thing:
				game.map.remove_thing(thing)
		S_MOVE_CREATURE:
			_parse_creature_move(msg)
		S_OPEN_CONTAINER:
			_parse_open_container(msg)
		S_CLOSE_CONTAINER:
			game.process_close_container(msg.get_u8())
		S_CREATE_CONTAINER:
			var cid := msg.get_u8()
			var slot := msg.get_u16()
			game.process_container_add_item(cid, slot, _get_item(msg))
		S_CHANGE_IN_CONTAINER:
			var cid := msg.get_u8()
			var slot := msg.get_u16()
			game.process_container_update_item(cid, slot, _get_item(msg))
		S_DELETE_IN_CONTAINER:
			var cid := msg.get_u8()
			var slot := msg.get_u16()
			var item_id := msg.get_u16()
			var last: Item = _get_item(msg, item_id) if item_id != 0 else null
			game.process_container_remove_item(cid, slot, last)
		S_SET_INVENTORY:
			var slot := msg.get_u8()
			game.process_inventory_change(slot, _get_item(msg))
		S_DELETE_INVENTORY:
			game.process_inventory_change(msg.get_u8(), null)
		S_AMBIENT:
			var intensity := msg.get_u8()
			var color := msg.get_u8()
			game.map.world_light = Vector2i(intensity, color)
		S_GRAPHICAL_EFFECT:
			_parse_magic_effect(msg)
		S_REMOVE_EFFECT:
			var pos := msg.get_position()
			var effect_id := msg.get_u16()
			var tile: Tile = game.map.get_tile(pos)
			if tile:
				for e in tile.effects:
					if e.id == effect_id:
						tile.remove_thing(e)
						break
		S_ANTHEM:
			var type := msg.get_u8()
			if type <= 2:
				msg.get_u16()
		S_CREATURE_DATA:
			_parse_creature_data(msg)
		S_CREATURE_HEALTH:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var hp := msg.get_u8()
			if c:
				c.health_percent = hp
				game.process_creature_changed(c)
		S_CREATURE_LIGHT:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var li := msg.get_u8()
			var lc := msg.get_u8()
			if c:
				c.light_intensity = li
				c.light_color = lc
		S_CREATURE_OUTFIT:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var outfit := _get_outfit(msg)
			if c:
				c.outfit = outfit
				c.type = Assets.get_outfit(outfit["look_type"])
				game.process_creature_changed(c)
		S_CREATURE_SPEED:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var base := msg.get_u16()
			var spd := msg.get_u16()
			if c:
				c.speed = spd
				if base != 0:
					c.base_speed = base
		S_CREATURE_SKULL:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var v := msg.get_u8()
			if c:
				c.skull = v
		S_CREATURE_PARTY:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var v := msg.get_u8()
			if c:
				c.shield = v
		S_CREATURE_UNPASS:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var v := msg.get_u8()
			if c:
				c.passable = v == 0
		S_CREATURE_MARKS:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var mark_type := msg.get_u8()
			var mark_color := msg.get_u8()
			if c:
				c.mark_color = -1 if mark_type == 0 else mark_color
		S_CREATURE_TYPE:
			var c: Creature = game.map.get_creature(msg.get_u32())
			var t := msg.get_u8()
			if c:
				c.kind = t
		S_GAME_NEWS:
			msg.skip(5)
		S_BLESSINGS:
			msg.skip(3)
		S_PREMIUM_TRIGGER:
			msg.skip(msg.get_u8())
		S_PLAYER_DATA_BASIC:
			_parse_player_info(msg)
		S_PLAYER_DATA:
			_parse_player_stats(msg)
		S_PLAYER_SKILLS:
			_parse_player_skills(msg)
		S_PLAYER_STATE:
			var states := msg.get_u64()
			msg.get_u8()  # icons counter
			game.player["states"] = states
			game.process_stats_changed()
		S_CLEAR_TARGET:
			game.process_attack_cancel(msg.get_u32())
		S_SPELL_DELAY:
			var spell := msg.get_u16()
			game.process_cooldown("spell", spell, msg.get_u32())
		S_SPELL_GROUP_DELAY:
			var group := msg.get_u8()
			game.process_cooldown("group", group, msg.get_u32())
		S_MULTI_USE_DELAY:
			game.process_cooldown("multiuse", 0, msg.get_u32())
		S_PLAYER_MODES:
			game.player["chase_mode"] = msg.get_u8()
			game.player["safe_mode"] = msg.get_u8() != 0
			game.player["pvp_mode"] = msg.get_u8()
		S_SET_STORE_DEEP_LINK:
			msg.get_u8()
		S_RESTING_AREA:
			msg.skip(2)
			msg.get_string()
		S_TALK:
			return _parse_talk(msg)
		S_CHANNELS:
			var count := msg.get_u8()
			var list: Array = []
			for i in count:
				var cid := msg.get_u16()
				list.append({"id": cid, "name": msg.get_string()})
			game.process_channel_list(list)
		S_OPEN_CHANNEL:
			var cid := msg.get_u16()
			var cname := msg.get_string()
			for i in msg.get_u16():
				msg.get_string()
			for i in msg.get_u16():
				msg.get_string()
			game.process_open_channel(cid, cname)
		S_OPEN_PRIVATE_CHANNEL:
			game.process_open_private_channel(msg.get_string())
		S_OPEN_OWN_CHANNEL:
			var cid := msg.get_u16()
			game.process_open_channel(cid, msg.get_string())
		S_CLOSE_CHANNEL:
			game.process_close_channel(msg.get_u16())
		S_TEXT_MESSAGE:
			return _parse_text_message(msg)
		S_CANCEL_WALK:
			game.process_walk_cancel(msg.get_u8())
		S_WALK_WAIT:
			game.process_walk_wait(msg.get_u16())
		S_UNJUSTIFIED_STATS:
			msg.skip(7)
		S_PVP_SITUATIONS:
			msg.get_u8()
		S_FLOOR_CHANGE_UP:
			_parse_floor_change(msg, -1)
		S_FLOOR_CHANGE_DOWN:
			_parse_floor_change(msg, 1)
		S_LOOT_CONTAINERS:
			msg.get_u8()
			for i in msg.get_u8():
				msg.skip(5)
		S_MONK_DATA:
			var sub := msg.get_u8()
			if sub == 2:
				for i in msg.get_u8():
					msg.get_u16()
			elif sub < 2:
				msg.get_u8()
		S_EXIVA_RESTRICTIONS:
			msg.skip(6)
			for list in 4:
				for i in msg.get_u16():
					msg.get_string()
		S_ITEMS_PRICE:
			for i in msg.get_u16():
				var item_id := msg.get_u16()
				var t := Assets.get_item(item_id)
				if t and t.classification > 0:
					msg.get_u8()
				msg.get_u64()
		S_VIP_ADD:
			var vid := msg.get_u32()
			var vname := msg.get_string()
			msg.get_string()  # description
			msg.get_u32()     # icon
			msg.get_u8()      # notify login
			var status := msg.get_u8()
			for i in msg.get_u8():
				msg.get_u8()  # group ids
			game.process_vip(vid, vname, status)
		S_VIP_STATE:
			var vid := msg.get_u32()
			game.process_vip_state(vid, msg.get_u8())
		S_VIP_GROUPS:
			for i in msg.get_u8():
				msg.get_u8()
				msg.get_string()
				msg.get_u8()
			msg.get_u8()
		S_TUTORIAL_HINT:
			msg.get_u8()
		S_COIN_BALANCE:
			if msg.get_u8() != 0:
				msg.skip(12)
		S_RESOURCE_BALANCE:
			var rtype := msg.get_u8()
			# charms / minor charms / bounty points / soul seals are u32 (14.10+, 15.13+)
			var value := msg.get_u32() if rtype in [30, 31, 32, 33, 86, 87] else msg.get_u64()
			game.process_resource_balance(rtype, value)
		S_WORLD_TIME:
			var hour := msg.get_u8()
			game.process_world_time(hour, msg.get_u8())
		S_COIN_BALANCE_UPDATING:
			if msg.get_u8() != 0:
				msg.skip(2 + 12)
		S_PLAYER_INVENTORY:
			for i in msg.get_u16():
				msg.get_u16()
				msg.get_u8()
				_read_packed_count(msg)
		_:
			return false
	return true


func _read_packed_count(msg: InputMessage) -> int:
	var b1 := msg.get_u8()
	if b1 < 0x40:
		return b1
	if b1 < 0x80:
		return ((b1 - 0x40) << 8) | msg.get_u8()
	return (msg.get_u8() << 16) | (msg.get_u8() << 8) | msg.get_u8()


func _parse_login(msg: InputMessage) -> void:
	var player_id := msg.get_u32()
	server_beat = msg.get_u16()
	speed_a = msg.get_double()
	speed_b = msg.get_double()
	speed_c = msg.get_double()
	msg.get_u8()  # can change pvp frame option
	msg.get_u8()  # expert mode enabled
	msg.get_string()  # store images url
	msg.get_u16()     # coin package size
	msg.get_u8()      # exiva button enabled
	game.process_login(player_id)


# --- map ------------------------------------------------------------------

func _parse_map_description(msg: InputMessage) -> void:
	var pos := msg.get_position()
	var map: GameMap = game.map
	var old_pos: Vector3i = game.local_player.position
	if not _map_known:
		game.local_player.position = pos
	map.central = pos
	_set_map_description(msg, pos.x - map.range_left, pos.y - map.range_top, pos.z, map.range_width(), map.range_height())
	_map_known = true
	map.prune()
	game.process_map_description(pos, old_pos)


func _parse_map_move(msg: InputMessage, d: Vector2i) -> void:
	var map: GameMap = game.map
	var pos := map.central + Vector3i(d.x, d.y, 0)
	if d.y < 0:
		_set_map_description(msg, pos.x - map.range_left, pos.y - map.range_top, pos.z, map.range_width(), 1)
	elif d.x > 0:
		_set_map_description(msg, pos.x + map.range_right, pos.y - map.range_top, pos.z, 1, map.range_height())
	elif d.y > 0:
		_set_map_description(msg, pos.x - map.range_left, pos.y + map.range_bottom, pos.z, map.range_width(), 1)
	else:
		_set_map_description(msg, pos.x - map.range_left, pos.y - map.range_top, pos.z, 1, map.range_height())
	map.central = pos
	map.prune()
	game.process_map_changed()


func _parse_floor_description(msg: InputMessage) -> void:
	var pos := msg.get_position()
	var floor := msg.get_u8()
	var map: GameMap = game.map
	if pos.z == floor:
		if not _map_known:
			game.local_player.position = pos
		map.central = pos
		_map_known = true
	_set_floor_description(msg, pos.x - map.range_left, pos.y - map.range_top, floor, map.range_width(), map.range_height(), pos.z - floor, 0)
	game.process_map_changed()


func _parse_floor_change(msg: InputMessage, dz: int) -> void:
	var map: GameMap = game.map
	var pos := map.central
	pos.z += dz
	var w := map.range_width()
	var h := map.range_height()
	var x0 := pos.x - map.range_left
	var y0 := pos.y - map.range_top
	var skip := 0
	if dz < 0:
		if pos.z == GameMap.SEA_FLOOR:
			var i := GameMap.SEA_FLOOR - GameMap.AWARE_UNDERGROUND_FLOOR_RANGE
			while i >= 0:
				skip = _set_floor_description(msg, x0, y0, i, w, h, 8 - i, skip)
				i -= 1
		elif pos.z > GameMap.SEA_FLOOR:
			_set_floor_description(msg, x0, y0, pos.z - GameMap.AWARE_UNDERGROUND_FLOOR_RANGE, w, h, 3, skip)
		pos.x += 1
		pos.y += 1
	else:
		if pos.z == GameMap.UNDERGROUND_FLOOR:
			var j := -1
			for i in range(pos.z, pos.z + GameMap.AWARE_UNDERGROUND_FLOOR_RANGE + 1):
				skip = _set_floor_description(msg, x0, y0, i, w, h, j, skip)
				j -= 1
		elif pos.z > GameMap.UNDERGROUND_FLOOR and pos.z < GameMap.MAX_Z - 1:
			_set_floor_description(msg, x0, y0, pos.z + GameMap.AWARE_UNDERGROUND_FLOOR_RANGE, w, h, -3, skip)
		pos.x -= 1
		pos.y -= 1
	map.central = pos
	map.prune()
	game.process_map_changed()


func _set_map_description(msg: InputMessage, x: int, y: int, z: int, width: int, height: int) -> void:
	var startz: int
	var endz: int
	var zstep: int
	if z > GameMap.SEA_FLOOR:
		startz = z - GameMap.AWARE_UNDERGROUND_FLOOR_RANGE
		endz = mini(z + GameMap.AWARE_UNDERGROUND_FLOOR_RANGE, GameMap.MAX_Z)
		zstep = 1
	else:
		startz = GameMap.SEA_FLOOR
		endz = 0
		zstep = -1
	var skip := 0
	var nz := startz
	while nz != endz + zstep:
		skip = _set_floor_description(msg, x, y, nz, width, height, z - nz, skip)
		if msg.overflow:
			return
		nz += zstep


func _set_floor_description(msg: InputMessage, x: int, y: int, z: int, width: int, height: int, offset: int, skip: int) -> int:
	for nx in width:
		for ny in height:
			var pos := Vector3i(x + nx + offset, y + ny + offset, z)
			if skip == 0:
				skip = _set_tile_description(msg, pos)
				if msg.overflow:
					return 0
			else:
				game.map.clean_tile(pos)
				skip -= 1
	return skip


func _set_tile_description(msg: InputMessage, pos: Vector3i) -> int:
	game.map.clean_tile(pos)
	for stack_pos in 256:
		if msg.peek_u16() >= 0xFF00:
			return msg.get_u16() & 0xFF
		if msg.overflow or msg.eof():
			return 0
		var thing := _get_thing(msg)
		if thing == null:
			return 0
		game.map.add_thing(thing, pos, stack_pos)
		_after_creature_placed(thing)
	return 0


func _after_creature_placed(thing: Thing) -> void:
	if thing is Creature and thing == game.local_player:
		(thing as Creature).stop_walk()


func _parse_tile_transform(msg: InputMessage) -> void:
	var thing := _get_mapped_thing(msg)
	var new_thing := _get_thing(msg)
	if thing == null:
		return
	var pos := thing.position
	var tile: Tile = game.map.get_tile(pos)
	var stack_pos := tile.stack_pos_of(thing) if tile else -1
	game.map.remove_thing(thing)
	game.map.add_thing(new_thing, pos, stack_pos)


func _parse_creature_move(msg: InputMessage) -> void:
	var thing := _get_mapped_thing(msg)
	var new_pos := msg.get_position()
	if thing == null or not thing.is_creature():
		push_warning("ProtocolGame: creature move without a creature")
		return
	var c: Creature = thing
	var old_pos := c.position
	game.map.remove_thing(c)
	game.map.add_thing(c, new_pos, -1)
	game.process_creature_moved(c, old_pos, new_pos)


func _get_mapped_thing(msg: InputMessage) -> Thing:
	var x := msg.get_u16()
	if x != 0xFFFF:
		var y := msg.get_u16()
		var z := msg.get_u8()
		var stack_pos := msg.get_u8()
		var thing: Thing = game.map.get_thing(Vector3i(x, y, z), stack_pos)
		if thing == null:
			push_warning("ProtocolGame: no thing at %s stackpos %d" % [Vector3i(x, y, z), stack_pos])
		return thing
	var creature_id := msg.get_u32()
	var c: Creature = game.map.get_creature(creature_id)
	if c == null:
		push_warning("ProtocolGame: no creature with id %d" % creature_id)
	return c


func _get_thing(msg: InputMessage) -> Thing:
	var id := msg.get_u16()
	if id == 0:
		push_warning("ProtocolGame: invalid thing id 0")
		msg.overflow = true
		return null
	if id == UNKNOWN_CREATURE or id == OUTDATED_CREATURE or id == CREATURE_TURN:
		return _get_creature(msg, id)
	return _get_item(msg, id)


func _get_creature(msg: InputMessage, type: int) -> Creature:
	var map: GameMap = game.map
	var creature: Creature = null
	if type == OUTDATED_CREATURE or type == UNKNOWN_CREATURE:
		var known := type != UNKNOWN_CREATURE
		if known:
			creature = map.get_creature(msg.get_u32())
		else:
			var remove_id := msg.get_u32()
			var id := msg.get_u32()
			if id == remove_id:
				creature = map.get_creature(id)
			else:
				map.remove_creature_by_id(remove_id)
			var kind := msg.get_u8()
			var master_id := 0
			if kind == Creature.Kind.SUMMON_OWN:
				master_id = msg.get_u32()
				if master_id != game.local_player.id:
					kind = Creature.Kind.SUMMON_OTHER
			var name := msg.get_string()
			if creature == null:
				if id == game.local_player.id:
					creature = game.local_player
				else:
					creature = Creature.new()
			creature.id = id
			creature.name = name
			creature.kind = kind
			creature.master_id = master_id
			map.creatures[id] = creature

		var health := msg.get_u8()
		var dir := msg.get_u8()
		var outfit := _get_outfit(msg)
		var light_i := msg.get_u8()
		var light_c := msg.get_u8()
		var spd := msg.get_u16()
		# creature icons (>= 12.81)
		for i in msg.get_u8():
			msg.skip(4)
		var skull := msg.get_u8()
		var shield := msg.get_u8()
		var emblem := 0
		if not known:
			emblem = msg.get_u8()
		var ctype := msg.get_u8()
		if ctype == Creature.Kind.SUMMON_OWN:
			msg.get_u32()  # master id
		elif ctype == Creature.Kind.PLAYER:
			var voc := msg.get_u8()
			if creature:
				creature.vocation = voc
		var icon := msg.get_u8()
		var mark := msg.get_u8()
		msg.get_u8()  # inspection type
		var unpass := msg.get_u8() != 0
		if creature:
			creature.health_percent = health
			creature.turn(dir)
			creature.outfit = outfit
			creature.type = Assets.get_outfit(outfit["look_type"])
			creature.light_intensity = light_i
			creature.light_color = light_c
			creature.speed = spd
			creature.skull = skull
			creature.shield = shield
			creature.emblem = emblem
			creature.icon = icon
			creature.passable = not unpass
			creature.mark_color = -1 if mark == 0xFF else mark
			if ctype > 0:
				creature.kind = ctype
	elif type == CREATURE_TURN:
		creature = map.get_creature(msg.get_u32())
		var dir := msg.get_u8()
		var unpass := msg.get_u8() != 0
		if creature:
			creature.turn(dir)
			creature.passable = not unpass
	return creature


func _get_item(msg: InputMessage, id: int = 0) -> Item:
	if id == 0:
		id = msg.get_u16()
	var item := Item.create(id)
	var t := item.type
	if t == null:
		push_warning("ProtocolGame: unknown item id %d (assets mismatch?)" % id)
		return item
	if t.is_stackable() or t.is_fluid_container() or t.is_splash():
		item.count = msg.get_u8()
	if t.is_container():
		var container_type := msg.get_u8()
		match container_type:
			1, 2, 8:
				msg.get_u32()
			3:
				msg.skip(8)
			9:
				msg.skip(8)
			11:
				msg.skip(12)
	if t.is_podium():
		var look_type := msg.get_u16()
		if look_type != 0:
			msg.skip(5)
		else:
			msg.get_u16()
		var mount := msg.get_u16()
		if mount != 0:
			msg.skip(4)
		msg.skip(2)  # direction, visible
	if t.classification > 0:
		item.tier = msg.get_u8()
	if t.has_expire():
		msg.get_u32()
		msg.get_u8()
	if t.is_wear_out():
		msg.get_u32()
		msg.get_u8()
	if t.is_deco_kit():
		msg.get_u16()
	return item


func _get_outfit(msg: InputMessage) -> Dictionary:
	var o := {"look_type": 0, "head": 0, "body": 0, "legs": 0, "feet": 0, "addons": 0, "mount": 0, "look_type_ex": 0}
	var look_type := msg.get_u16()
	if look_type != 0:
		o["look_type"] = look_type
		o["head"] = msg.get_u8()
		o["body"] = msg.get_u8()
		o["legs"] = msg.get_u8()
		o["feet"] = msg.get_u8()
		o["addons"] = msg.get_u8()
	else:
		o["look_type_ex"] = msg.get_u16()
	var mount := msg.get_u16()
	if mount != 0:
		msg.skip(4)  # mount colours
	o["mount"] = mount
	return o


func _parse_creature_data(msg: InputMessage) -> void:
	var creature_id := msg.get_u32()
	var type := msg.get_u8()
	match type:
		0:
			_get_creature(msg, 0)  # not sent by 15.x servers
		11, 12, 13:
			var v := msg.get_u8()
			var c: Creature = game.map.get_creature(creature_id)
			if c and type == 13:
				c.vocation = v
		14:
			for i in msg.get_u8():
				msg.skip(4)


func _parse_magic_effect(msg: InputMessage) -> void:
	var pos := msg.get_position()
	var effect_type := msg.get_u8()
	while effect_type != 0 and not msg.overflow:
		match effect_type:
			1, 2:  # delta / delay
				msg.get_u8()
			4, 5:  # distance effect / reversed
				var shot := msg.get_u16()
				var ox := msg.get_i8()
				var oy := msg.get_i8()
				msg.get_u8()  # effect source (>= 15.14)
				var other := Vector3i(pos.x + ox, pos.y + oy, pos.z)
				if effect_type == 4:
					game.process_missile(shot, pos, other)
				else:
					game.process_missile(shot, other, pos)
			3:
				var effect_id := msg.get_u16()
				msg.get_u8()  # effect source
				game.process_effect(effect_id, pos)
			6:
				msg.get_u8()
				msg.get_u16()
			7:
				msg.skip(4)
		effect_type = msg.get_u8()


func _parse_open_container(msg: InputMessage) -> void:
	var cid := msg.get_u8()
	var container_item := _get_item(msg)
	var cname := msg.get_string()
	var capacity := msg.get_u8()
	var has_parent := msg.get_u8() != 0
	msg.get_u8()  # show search icon
	msg.get_u8()  # unlocked (drag and drop)
	msg.get_u8()  # has pages
	var size := msg.get_u16()
	var first_index := msg.get_u16()
	var items: Array[Item] = []
	for i in msg.get_u8():
		items.append(_get_item(msg))
	msg.get_u8()  # filter category
	for i in msg.get_u8():
		msg.get_u8()
		msg.get_string()
	msg.get_u8()  # is moveable
	msg.get_u8()  # is holding
	game.process_open_container(cid, container_item, cname, capacity, has_parent, items, size, first_index)


func _parse_player_info(msg: InputMessage) -> void:
	game.player["premium"] = msg.get_u8() != 0
	msg.get_u32()  # premium expiration
	game.player["vocation"] = msg.get_u8()
	msg.get_u8()   # prey enabled
	var spells: Array = []
	for i in msg.get_u16():
		spells.append(msg.get_u16())
	game.player["spells"] = spells
	msg.get_u8()   # magic shield active
	game.process_stats_changed()


func _parse_player_stats(msg: InputMessage) -> void:
	var p: Dictionary = game.player
	p["health"] = msg.get_u32()
	p["max_health"] = msg.get_u32()
	p["free_capacity"] = msg.get_u32() / 100
	p["experience"] = msg.get_u64()
	p["level"] = msg.get_u16()
	p["level_percent"] = msg.get_u16()  # 15.20+: u16 (hundredths of a percent)
	p["xp_rate_base"] = msg.get_u16()
	p["xp_rate_low_level"] = msg.get_u16()
	p["xp_rate_boost"] = msg.get_u16()
	p["xp_rate_stamina"] = msg.get_u16()
	p["mana"] = msg.get_u32()
	p["max_mana"] = msg.get_u32()
	p["soul"] = msg.get_u8()
	p["stamina"] = msg.get_u16()
	p["base_speed"] = msg.get_u16()
	p["regeneration"] = msg.get_u16()
	p["offline_training"] = msg.get_u16()
	p["xp_boost_time"] = msg.get_u16()
	msg.get_u8()  # store xp boost enabled
	p["mana_shield"] = msg.get_u32()
	p["max_mana_shield"] = msg.get_u32()
	game.process_stats_changed()


func _parse_player_skills(msg: InputMessage) -> void:
	var skills: Dictionary = game.skills
	skills["magic"] = msg.get_u16()
	skills["magic_base"] = msg.get_u16()
	msg.get_u16()  # base + loyalty
	skills["magic_percent"] = msg.get_u16() / 100
	const NAMES := ["fist", "club", "sword", "axe", "distance", "shielding", "fishing"]
	for n in NAMES:
		skills[n] = msg.get_u16()
		skills[n + "_base"] = msg.get_u16()
		msg.get_u16()  # base + loyalty
		skills[n + "_percent"] = msg.get_u16() / 100
	msg.get_u8()  # concoctions
	# GameCharacterSkillStats (>= 14.10)
	skills["capacity"] = msg.get_u32() / 100
	skills["base_capacity"] = msg.get_u32() / 100
	skills["flat_damage_healing"] = msg.get_u16()
	skills["attack_value"] = msg.get_u16()
	skills["attack_element"] = msg.get_u8()
	skills["converted_damage"] = msg.get_double()
	skills["converted_element"] = msg.get_u8()
	skills["life_leech"] = msg.get_double()
	skills["mana_leech"] = msg.get_double()
	skills["critical_chance"] = msg.get_double()
	skills["critical_damage"] = msg.get_double()
	skills["onslaught"] = msg.get_double()
	skills["defense"] = msg.get_u16()
	skills["armor"] = msg.get_u16()
	skills["mantra"] = msg.get_u16()  # monk (>= 15.00)
	skills["mitigation"] = msg.get_double()
	skills["dodge"] = msg.get_double()
	skills["damage_reflection"] = msg.get_u16()
	var absorbs := {}
	for i in msg.get_u8():
		var combat := msg.get_u8()
		absorbs[combat] = msg.get_double()
	skills["absorbs"] = absorbs
	skills["momentum"] = msg.get_double()
	skills["transcendence"] = msg.get_double()
	skills["amplification"] = msg.get_double()
	game.process_stats_changed()


func _parse_talk(msg: InputMessage) -> bool:
	var statement := msg.get_u32()
	var name := msg.get_string()
	if statement > 0:
		msg.get_u8()  # name suffix
	var level := msg.get_u16()
	var mode := msg.get_u8()
	var channel_id := 0
	var pos := Vector3i(-1, -1, -1)
	match mode:
		Mode.SAY, Mode.WHISPER, Mode.YELL, Mode.NPC_TO, Mode.BARK_LOW, Mode.BARK_LOUD, Mode.SPELL, Mode.NPC_FROM_START_BLOCK, Mode.POTION:
			pos = msg.get_position()
		Mode.CHANNEL, Mode.CHANNEL_MANAGEMENT, Mode.CHANNEL_HIGHLIGHT, Mode.GM_CHANNEL:
			channel_id = msg.get_u16()
		Mode.NPC_FROM, Mode.PRIVATE_FROM, Mode.PRIVATE_TO, Mode.GM_BROADCAST, Mode.GM_PRIVATE_FROM:
			pass
		_:
			push_warning("ProtocolGame: unknown talk mode %d" % mode)
			return false
	var text := msg.get_string()
	game.process_talk(name, level, mode, text, channel_id, pos)
	return true


func _parse_text_message(msg: InputMessage) -> bool:
	var mode := msg.get_u8()
	var text := ""
	match mode:
		Mode.CHANNEL_MANAGEMENT, Mode.GUILD, Mode.PARTY_MANAGEMENT, Mode.PARTY:
			msg.get_u16()  # channel id
			text = msg.get_string()
		Mode.DAMAGE_DEALT, Mode.DAMAGE_RECEIVED, Mode.DAMAGE_OTHERS:
			var pos := msg.get_position()
			var v1 := msg.get_u32()
			var c1 := msg.get_u8()
			var v2 := msg.get_u32()
			var c2 := msg.get_u8()
			text = msg.get_string()
			if v1 != 0:
				game.process_animated_text(str(v1), c1, pos)
			if v2 != 0:
				game.process_animated_text(str(v2), c2, pos)
		Mode.HEAL, Mode.MANA, Mode.HEAL_OTHERS:
			var pos := msg.get_position()
			var v := msg.get_u32()
			var c := msg.get_u8()
			text = msg.get_string()
			game.process_animated_text(str(v), c, pos)
		Mode.EXP, Mode.EXP_OTHERS:
			var pos := msg.get_position()
			var v := msg.get_u64()
			var c := msg.get_u8()
			text = msg.get_string()
			game.process_animated_text(str(v), c, pos)
		_:
			if mode > Mode.POTION + 10:
				push_warning("ProtocolGame: unknown message mode %d" % mode)
				return false
			text = msg.get_string()
	game.process_text_message(mode, text)
	return true
