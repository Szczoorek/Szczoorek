extends Node
## Drives the real UI against tools/mock_server.py and saves screenshots.
##   xvfb-run godot --rendering-driver opengl3 res://tests/screenshot.tscn -- <out_dir>

var out_dir := "user://screens"


func _ready() -> void:
	var args := OS.get_cmdline_user_args()
	if not args.is_empty():
		out_dir = args[0]
	DirAccess.make_dir_recursive_absolute(out_dir)
	var main: Control = load("res://scenes/main.tscn").instantiate()
	add_child(main)
	await _frames(5)
	main._assets_edit.text = ProjectSettings.globalize_path("res://tests/fixture_assets")
	main._url_edit.text = "http://127.0.0.1:8080/login.php"
	main._account_edit.text = "tester@example.com"
	main._password_edit.text = "secret"
	await main._load_assets()
	await _frames(5)
	_shot("1_login")
	main._do_login()
	await _until(func() -> bool: return main._chars.visible)
	await _frames(5)
	_shot("2_characters")
	main._enter_game()
	await _until(func() -> bool: return Game.is_online())
	await _frames(30)
	Game.say("rat")
	await _wait(0.4)
	Game.say("Hello from Godot 4.7!")
	await _wait(0.3)
	Game.walk(2)
	await _wait(0.15)
	_shot("3_game_walking")
	await _wait(1.0)
	Game.say("fire")
	await _wait(0.12)
	_shot("4_effects")
	Game.say("dark")
	await _wait(0.5)
	_shot("5_night_light")
	Game.logout()
	await _wait(0.5)
	get_tree().quit()


func _shot(name: String) -> void:
	var img := get_viewport().get_texture().get_image()
	img.save_png(out_dir.path_join(name + ".png"))
	print("saved ", out_dir.path_join(name + ".png"))


func _frames(n: int) -> void:
	for i in n:
		await get_tree().process_frame


func _wait(s: float) -> void:
	await get_tree().create_timer(s).timeout


func _until(cond: Callable, timeout_s: float = 10.0) -> void:
	var end := Time.get_ticks_msec() + int(timeout_s * 1000)
	while not cond.call() and Time.get_ticks_msec() < end:
		await get_tree().process_frame
