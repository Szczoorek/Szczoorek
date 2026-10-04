extends Control
## Client shell: login screen -> character list -> game screen
## (OTClient modules client_entergame, game_interface, game_console,
## game_inventory, game_healthinfo, game_skills, game_containers).

var _login: Control
var _chars: Control
var _game: Control

# login widgets
var _assets_edit: LineEdit
var _assets_status: Label
var _url_edit: LineEdit
var _account_edit: LineEdit
var _password_edit: LineEdit
var _remember: CheckBox
var _login_status: Label
var _login_button: Button
var _http: HttpLogin
var _dir_dialog: FileDialog

# character list
var _char_list: ItemList
var _characters: Array = []
var _session_key := ""

# game widgets
var map_view: MapView
var _tabs: TabContainer
var _chat_line: LineEdit
var _channel_logs := {}     # channel id (int) or name (String) -> RichTextLabel
var _status: Label
var _hp_bar: ProgressBar
var _mp_bar: ProgressBar
var _skills_label: Label
var _inv_slots := {}
var _containers_box: VBoxContainer
var _vip_label: Label
var _info: Label

const DEFAULT_CHANNEL := 0
const SERVER_LOG := -1
const MOVE_KEYS := {
	KEY_UP: 0, KEY_RIGHT: 1, KEY_DOWN: 2, KEY_LEFT: 3,
	KEY_KP_8: 0, KEY_KP_6: 1, KEY_KP_2: 2, KEY_KP_4: 3,
	KEY_KP_9: 4, KEY_KP_3: 5, KEY_KP_1: 6, KEY_KP_7: 7,
	KEY_W: 0, KEY_D: 1, KEY_S: 2, KEY_A: 3, KEY_E: 4, KEY_C: 5, KEY_Z: 6, KEY_Q: 7,
}


func _ready() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	_build_login()
	_build_char_list()
	_build_game()
	_show(_login)
	Game.login_error.connect(func(t: String) -> void: _on_login_problem(t))
	Game.login_wait.connect(func(t: String, s: int) -> void: _on_login_problem("%s\n(retry in %d s)" % [t, s]))
	Game.login_advice.connect(func(t: String) -> void: _log(SERVER_LOG, t, Color.ORANGE))
	Game.game_started.connect(_on_game_started)
	Game.game_ended.connect(_on_game_ended)
	Game.stats_changed.connect(_refresh_stats)
	Game.inventory_changed.connect(func(_s: int) -> void: _refresh_inventory())
	Game.containers_changed.connect(_refresh_containers)
	Game.text_message.connect(_on_text_message)
	Game.talk.connect(_on_talk)
	Game.channels_listed.connect(_on_channels_listed)
	Game.channel_opened.connect(func(id: int, n: String) -> void: _channel_tab(id, n))
	Game.channel_closed.connect(_on_channel_closed)
	Game.private_channel_opened.connect(func(n: String) -> void: _channel_tab(n, n))
	Game.death.connect(func(_t: int, _p: int) -> void: _log(SERVER_LOG, "You are dead.", Color.RED))
	Game.vip_changed.connect(_refresh_vips)
	if not ClientConfig.assets_path.is_empty() and FileAccess.file_exists(ClientConfig.assets_path.path_join("catalog-content.json")):
		_load_assets()


func _show(screen: Control) -> void:
	for s in [_login, _chars, _game]:
		s.visible = s == screen


# --- login ------------------------------------------------------------------------

func _panel(title: String) -> Array:
	var bg := ColorRect.new()
	bg.color = Color(0.08, 0.09, 0.11)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var center := CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	bg.add_child(center)
	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(460, 0)
	center.add_child(panel)
	var margin := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		margin.add_theme_constant_override("margin_" + side, 16)
	panel.add_child(margin)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 8)
	margin.add_child(box)
	var label := Label.new()
	label.text = title
	label.add_theme_font_size_override("font_size", 20)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	box.add_child(label)
	return [bg, box]


func _field(box: Container, caption: String, edit: Control) -> void:
	var row := HBoxContainer.new()
	var l := Label.new()
	l.text = caption
	l.custom_minimum_size.x = 110
	row.add_child(l)
	edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(edit)
	box.add_child(row)


func _build_login() -> void:
	var p := _panel("OTClient Godot - Tibia 15.25")
	_login = p[0]
	var box: VBoxContainer = p[1]

	_assets_edit = LineEdit.new()
	_assets_edit.text = ClientConfig.assets_path
	_assets_edit.placeholder_text = "Tibia 15.25 client 'assets' folder"
	var row := HBoxContainer.new()
	var l := Label.new()
	l.text = "Assets folder"
	l.custom_minimum_size.x = 110
	row.add_child(l)
	_assets_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(_assets_edit)
	var browse := Button.new()
	browse.text = "..."
	browse.pressed.connect(func() -> void: _dir_dialog.popup_centered(Vector2i(700, 500)))
	row.add_child(browse)
	var load_btn := Button.new()
	load_btn.text = "Load"
	load_btn.pressed.connect(_load_assets)
	row.add_child(load_btn)
	box.add_child(row)
	_assets_status = Label.new()
	_assets_status.text = "Assets not loaded."
	_assets_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(_assets_status)

	_dir_dialog = FileDialog.new()
	_dir_dialog.file_mode = FileDialog.FILE_MODE_OPEN_DIR
	_dir_dialog.access = FileDialog.ACCESS_FILESYSTEM
	_dir_dialog.dir_selected.connect(func(d: String) -> void:
		_assets_edit.text = d
		_load_assets())
	add_child(_dir_dialog)

	box.add_child(HSeparator.new())
	_url_edit = LineEdit.new()
	_url_edit.text = ClientConfig.login_url
	_field(box, "Login URL", _url_edit)
	_account_edit = LineEdit.new()
	_account_edit.text = ClientConfig.account
	_account_edit.placeholder_text = "e-mail / account"
	_field(box, "Account", _account_edit)
	_password_edit = LineEdit.new()
	_password_edit.secret = true
	_password_edit.text = ClientConfig.password
	_password_edit.text_submitted.connect(func(_t: String) -> void: _do_login())
	_field(box, "Password", _password_edit)
	_remember = CheckBox.new()
	_remember.text = "Remember password"
	_remember.button_pressed = ClientConfig.remember_password
	box.add_child(_remember)
	_login_button = Button.new()
	_login_button.text = "Login"
	_login_button.pressed.connect(_do_login)
	box.add_child(_login_button)
	_login_status = Label.new()
	_login_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(_login_status)

	_http = HttpLogin.new()
	add_child(_http)
	_http.finished.connect(_on_http_login)


func _load_assets() -> void:
	var path := _assets_edit.text.strip_edges()
	_assets_status.text = "Loading assets..."
	await get_tree().process_frame
	if Assets.load_assets(path):
		ClientConfig.assets_path = path
		ClientConfig.save_settings()
		_assets_status.text = "Loaded %d items, %d outfits, %d sprite sheets." % [Assets.items.size(), Assets.outfits.size(), Assets.sprites.sheets.size()]
	else:
		_assets_status.text = "Error: " + Assets.error


func _do_login() -> void:
	if not Assets.loaded:
		_load_assets()
		if not Assets.loaded:
			_login_status.text = "Load the client assets first."
			return
	ClientConfig.login_url = _url_edit.text.strip_edges()
	ClientConfig.account = _account_edit.text.strip_edges()
	ClientConfig.remember_password = _remember.button_pressed
	ClientConfig.password = _password_edit.text
	ClientConfig.save_settings()
	_login_status.text = "Connecting to login server..."
	_login_button.disabled = true
	_http.login(ClientConfig.login_url, ClientConfig.account, _password_edit.text)


func _on_http_login(result: Dictionary) -> void:
	_login_button.disabled = false
	if not result.get("ok", false):
		_login_status.text = str(result.get("error", "Login failed"))
		return
	_login_status.text = ""
	_session_key = result["session_key"]
	_characters = result["characters"]
	_char_list.clear()
	for c in _characters:
		_char_list.add_item("%s  (%s)   level %d %s" % [c["name"], c["world"], c["level"], c["vocation"]])
	if not _characters.is_empty():
		_char_list.select(0)
	_show(_chars)
	_char_list.grab_focus()


func _on_login_problem(text: String) -> void:
	_show(_chars if not _characters.is_empty() else _login)
	_login_status.text = text
	var dlg := AcceptDialog.new()
	dlg.title = "Login"
	dlg.dialog_text = text
	add_child(dlg)
	dlg.popup_centered()


# --- character list ---------------------------------------------------------------

func _build_char_list() -> void:
	var p := _panel("Character List")
	_chars = p[0]
	var box: VBoxContainer = p[1]
	_char_list = ItemList.new()
	_char_list.custom_minimum_size = Vector2(420, 260)
	_char_list.item_activated.connect(func(_i: int) -> void: _enter_game())
	box.add_child(_char_list)
	var row := HBoxContainer.new()
	var back := Button.new()
	back.text = "Back"
	back.pressed.connect(func() -> void: _show(_login))
	row.add_child(back)
	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(spacer)
	var enter := Button.new()
	enter.text = "Enter Game"
	enter.pressed.connect(_enter_game)
	row.add_child(enter)
	box.add_child(row)


func _enter_game() -> void:
	var sel := _char_list.get_selected_items()
	if sel.is_empty():
		return
	var c: Dictionary = _characters[sel[0]]
	_login_status.text = "Connecting to %s:%d..." % [c["host"], c["port"]]
	Game.enter_game(c, _session_key)


# --- game screen ------------------------------------------------------------------

func _build_game() -> void:
	_game = HBoxContainer.new()
	_game.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(_game)

	var left := VSplitContainer.new()
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_game.add_child(left)
	map_view = MapView.new()
	map_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	map_view.custom_minimum_size = Vector2(480, 352)
	map_view.tile_clicked.connect(_on_tile_clicked)
	left.add_child(map_view)

	var console := VBoxContainer.new()
	console.custom_minimum_size.y = 170
	left.add_child(console)
	_tabs = TabContainer.new()
	_tabs.size_flags_vertical = Control.SIZE_EXPAND_FILL
	console.add_child(_tabs)
	_channel_tab(DEFAULT_CHANNEL, "Local Chat")
	_channel_tab(SERVER_LOG, "Server Log")
	var chat_row := HBoxContainer.new()
	_chat_line = LineEdit.new()
	_chat_line.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_chat_line.placeholder_text = "Press Enter to talk"
	_chat_line.text_submitted.connect(_on_chat_submit)
	chat_row.add_child(_chat_line)
	var channels_btn := Button.new()
	channels_btn.text = "Channels"
	channels_btn.pressed.connect(func() -> void: Game.protocol.send_request_channels())
	chat_row.add_child(channels_btn)
	console.add_child(chat_row)

	var right_scroll := ScrollContainer.new()
	right_scroll.custom_minimum_size.x = 230
	right_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_game.add_child(right_scroll)
	var right := VBoxContainer.new()
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_scroll.add_child(right)

	_status = Label.new()
	right.add_child(_status)
	_hp_bar = _bar(right, Color(0.8, 0.15, 0.15))
	_mp_bar = _bar(right, Color(0.2, 0.3, 0.9))

	var inv := GridContainer.new()
	inv.columns = 3
	# Tibia inventory layout: necklace head backpack / left armor right / ring legs ammo / - feet purse
	for slot in [2, 1, 3, 6, 4, 5, 9, 7, 10, 0, 8, 11]:
		var s := ItemSlot.new()
		if slot == 0:
			s.modulate.a = 0.0
		else:
			s.placeholder = Game.SLOT_NAMES[slot]
			_inv_slots[slot] = s
			s.gui_input.connect(_on_inventory_input.bind(slot))
		inv.add_child(s)
	right.add_child(inv)

	_skills_label = Label.new()
	_skills_label.add_theme_font_size_override("font_size", 12)
	right.add_child(_skills_label)
	_containers_box = VBoxContainer.new()
	right.add_child(_containers_box)
	_vip_label = Label.new()
	_vip_label.add_theme_font_size_override("font_size", 12)
	right.add_child(_vip_label)
	_info = Label.new()
	_info.add_theme_font_size_override("font_size", 11)
	_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_info.text = "Move: arrows / numpad / WASD+QEZC\nCtrl+arrow: turn   Esc: stop\nLeft click: walk   Shift+click: look\nRight click: use / attack\nCtrl+right click: follow"
	right.add_child(_info)

	var buttons := HBoxContainer.new()
	var light_btn := CheckButton.new()
	light_btn.text = "Light"
	light_btn.button_pressed = true
	light_btn.toggled.connect(func(on: bool) -> void: map_view.light_enabled = on)
	buttons.add_child(light_btn)
	var logout := Button.new()
	logout.text = "Logout"
	logout.pressed.connect(func() -> void: Game.logout())
	buttons.add_child(logout)
	right.add_child(buttons)


func _bar(parent: Control, color: Color) -> ProgressBar:
	var b := ProgressBar.new()
	b.custom_minimum_size.y = 16
	var fill := StyleBoxFlat.new()
	fill.bg_color = color
	b.add_theme_stylebox_override("fill", fill)
	parent.add_child(b)
	return b


func _on_game_started() -> void:
	_show(_game)
	for log in _channel_logs.values():
		(log as RichTextLabel).clear()
	_refresh_stats()
	_refresh_inventory()
	_refresh_containers()
	map_view.grab_focus()


func _on_game_ended(reason: String) -> void:
	_show(_chars if not _characters.is_empty() else _login)
	if not reason.is_empty():
		_login_status.text = reason


func _refresh_stats() -> void:
	var p := Game.player
	var hp: int = p.get("health", 0)
	var mhp: int = maxi(1, p.get("max_health", 1))
	var mp: int = p.get("mana", 0)
	var mmp: int = maxi(1, p.get("max_mana", 1))
	_hp_bar.max_value = mhp
	_hp_bar.value = hp
	_hp_bar.tooltip_text = "Health %d / %d" % [hp, mhp]
	_mp_bar.max_value = mmp
	_mp_bar.value = mp
	_mp_bar.tooltip_text = "Mana %d / %d" % [mp, mmp]
	_status.text = "%s\nLevel %d (%.2f%%)\nExperience %d\nHP %d/%d  MP %d/%d\nCap %d  Soul %d\nStamina %d:%02d  Speed %d" % [
		Game.character_name, p.get("level", 0), p.get("level_percent", 0) / 100.0, p.get("experience", 0),
		hp, mhp, mp, mmp, p.get("free_capacity", 0), p.get("soul", 0),
		p.get("stamina", 0) / 60, p.get("stamina", 0) % 60, Game.local_player.speed]
	var s := Game.skills
	if s.is_empty():
		_skills_label.text = ""
		return
	var lines := ["Magic level %d" % s.get("magic", 0)]
	for n in ["fist", "club", "sword", "axe", "distance", "shielding", "fishing"]:
		lines.append("%s %d" % [n.capitalize(), s.get(n, 0)])
	_skills_label.text = "\n".join(lines)


func _refresh_inventory() -> void:
	for slot in _inv_slots:
		(_inv_slots[slot] as ItemSlot).item = Game.inventory[slot] if slot < Game.inventory.size() else null


func _refresh_containers() -> void:
	for c in _containers_box.get_children():
		c.queue_free()
	for cid in Game.containers:
		var cont: Dictionary = Game.containers[cid]
		var header := HBoxContainer.new()
		var title := Label.new()
		title.text = "%s (%d/%d)" % [cont["name"], cont["size"], cont["capacity"]]
		title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		header.add_child(title)
		if cont["has_parent"]:
			var up := Button.new()
			up.text = "^"
			up.pressed.connect(func() -> void: Game.protocol.send_up_container(cid))
			header.add_child(up)
		var close := Button.new()
		close.text = "x"
		close.pressed.connect(func() -> void: Game.protocol.send_close_container(cid))
		header.add_child(close)
		_containers_box.add_child(header)
		var grid := GridContainer.new()
		grid.columns = 5
		var items: Array = cont["items"]
		for i in items.size():
			var slot := ItemSlot.new()
			slot.item = items[i]
			var index: int = int(cont["first_index"]) + i
			slot.gui_input.connect(_on_container_item_input.bind(cid, index))
			grid.add_child(slot)
		_containers_box.add_child(grid)


func _refresh_vips() -> void:
	var lines := ["VIP"]
	for v in Game.vips.values():
		lines.append(("  * " if v["online"] else "    ") + str(v["name"]))
	_vip_label.text = "\n".join(lines)


func _on_inventory_input(event: InputEvent, slot: int) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT:
		var it: Item = Game.inventory[slot]
		if it:
			Game.protocol.send_use_item(Vector3i(0xFFFF, slot, 0), it.id, 0, Game._free_container_index())


func _on_container_item_input(event: InputEvent, cid: int, index: int) -> void:
	if event is InputEventMouseButton and event.pressed:
		var items: Array = Game.containers[cid]["items"]
		var i: int = index - int(Game.containers[cid]["first_index"])
		if i < 0 or i >= items.size():
			return
		var it: Item = items[i]
		var pos := Vector3i(0xFFFF, 0x40 | cid, index)
		if event.button_index == MOUSE_BUTTON_RIGHT:
			Game.protocol.send_use_item(pos, it.id, index, cid)
		elif event.shift_pressed:
			Game.protocol.send_look(pos, it.id, index)


# --- console ---------------------------------------------------------------------

func _channel_tab(key, title: String) -> RichTextLabel:
	if _channel_logs.has(key):
		return _channel_logs[key]
	var log := RichTextLabel.new()
	log.name = title
	log.scroll_following = true
	log.selection_enabled = true
	log.add_theme_font_size_override("normal_font_size", 13)
	log.set_meta("channel", key)
	_tabs.add_child(log)
	_channel_logs[key] = log
	return log


func _log(key, text: String, color: Color = Color(0.85, 0.85, 0.85)) -> void:
	var log := _channel_tab(key, str(key))
	var t := Time.get_time_dict_from_system()
	log.push_color(color)
	log.add_text("%02d:%02d %s\n" % [t["hour"], t["minute"], text])
	log.pop()


func _on_text_message(mode: int, text: String) -> void:
	var color := Color(0.95, 0.95, 0.95)
	match mode:
		ProtocolGame.Mode.WARNING, ProtocolGame.Mode.FAILURE:
			color = Color(0.95, 0.3, 0.3)
		ProtocolGame.Mode.LOOK, ProtocolGame.Mode.LOGIN, ProtocolGame.Mode.GAME:
			color = Color(0.4, 0.95, 0.4)
		ProtocolGame.Mode.LOOT:
			color = Color(0.9, 0.9, 0.9)
	_log(SERVER_LOG, text, color)
	if mode in [ProtocolGame.Mode.LOOK, ProtocolGame.Mode.LOGIN, ProtocolGame.Mode.FAILURE, ProtocolGame.Mode.STATUS, ProtocolGame.Mode.GAME, ProtocolGame.Mode.WARNING]:
		_log(DEFAULT_CHANNEL, text, color)


func _on_talk(name: String, level: int, mode: int, text: String, channel_id: int, _pos: Vector3i) -> void:
	var who := name if level == 0 else "%s [%d]" % [name, level]
	match mode:
		ProtocolGame.Mode.SAY, ProtocolGame.Mode.SPELL, ProtocolGame.Mode.NPC_TO, ProtocolGame.Mode.POTION:
			_log(DEFAULT_CHANNEL, "%s: %s" % [who, text], Color(0.95, 0.95, 0.2))
		ProtocolGame.Mode.WHISPER:
			_log(DEFAULT_CHANNEL, "%s whispers: %s" % [who, text], Color(0.95, 0.95, 0.2))
		ProtocolGame.Mode.YELL:
			_log(DEFAULT_CHANNEL, "%s yells: %s" % [who, text.to_upper()], Color(0.95, 0.95, 0.2))
		ProtocolGame.Mode.NPC_FROM, ProtocolGame.Mode.NPC_FROM_START_BLOCK:
			_log(DEFAULT_CHANNEL, "%s: %s" % [who, text], Color(0.37, 0.97, 0.97))
		ProtocolGame.Mode.CHANNEL, ProtocolGame.Mode.CHANNEL_HIGHLIGHT, ProtocolGame.Mode.GM_CHANNEL, ProtocolGame.Mode.CHANNEL_MANAGEMENT:
			_log(channel_id, "%s: %s" % [who, text], Color(0.95, 0.95, 0.2))
		ProtocolGame.Mode.PRIVATE_FROM, ProtocolGame.Mode.GM_PRIVATE_FROM:
			_channel_tab(name, name)
			_log(name, "%s: %s" % [who, text], Color(0.37, 0.97, 0.97))
		_:
			_log(SERVER_LOG, "%s: %s" % [who, text], Color(0.95, 0.5, 0.2))


func _on_channels_listed(channels: Array) -> void:
	var popup := PopupMenu.new()
	for c in channels:
		popup.add_item(c["name"], c["id"])
	popup.id_pressed.connect(func(id: int) -> void: Game.protocol.send_join_channel(id))
	add_child(popup)
	popup.popup_centered(Vector2i(240, 300))


func _on_channel_closed(cid: int) -> void:
	if _channel_logs.has(cid) and cid > 0:
		_channel_logs[cid].queue_free()
		_channel_logs.erase(cid)


func _on_chat_submit(text: String) -> void:
	_chat_line.clear()
	map_view.grab_focus()
	text = text.strip_edges()
	if text.is_empty():
		return
	var tab := _tabs.get_current_tab_control()
	var key = tab.get_meta("channel") if tab else DEFAULT_CHANNEL
	if text.begins_with("*") and text.count("*") >= 2:
		var parts := text.substr(1).split("*", true, 1)
		Game.protocol.send_private_message(parts[0].strip_edges(), parts[1].strip_edges())
	elif typeof(key) == TYPE_STRING:
		Game.protocol.send_private_message(key, text)
		_log(key, "%s: %s" % [Game.character_name, text], Color(0.6, 0.8, 1.0))
	elif key is int and key > 0:
		Game.protocol.send_channel_message(key, text)
	else:
		Game.say(text)


# --- input -----------------------------------------------------------------------

func _unhandled_input(event: InputEvent) -> void:
	if not Game.is_online() or not _game.visible:
		return
	if event is InputEventKey and event.pressed:
		var k: InputEventKey = event
		if k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER:
			_chat_line.grab_focus()
			get_viewport().set_input_as_handled()
			return
		if k.keycode == KEY_ESCAPE:
			Game.stop_walk()
			get_viewport().set_input_as_handled()
			return
		if MOVE_KEYS.has(k.keycode):
			var dir: int = MOVE_KEYS[k.keycode]
			if k.ctrl_pressed and dir < 4:
				Game.turn(dir)
			else:
				Game.walk(dir)
			get_viewport().set_input_as_handled()


func _on_tile_clicked(pos: Vector3i, button: int, mods: int) -> void:
	if not Game.is_online():
		return
	var tile := Game.map.get_tile(pos)
	var creature := tile.top_creature() if tile else null
	if button == MOUSE_BUTTON_LEFT:
		if mods & KEY_MASK_SHIFT:
			Game.look_at(pos)
		elif mods & KEY_MASK_CTRL:
			if creature:
				Game.attack(creature)
			else:
				Game.use_at(pos)
		else:
			var path := Game.find_path(Game.local_player.position, pos)
			if not path.is_empty():
				Game.protocol.send_auto_walk(path)
	elif button == MOUSE_BUTTON_RIGHT:
		if creature and creature != Game.local_player:
			if mods & KEY_MASK_CTRL:
				Game.follow(creature)
			else:
				Game.attack(creature)
		else:
			Game.use_at(pos)
	elif button == MOUSE_BUTTON_MIDDLE:
		Game.look_at(pos)
