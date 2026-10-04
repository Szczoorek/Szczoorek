class_name HttpLogin
extends Node
## Tibia 12+ web login (login.php / login service) as used by OTClient's
## LoginHttp: POST {"email","password","stayloggedin","type":"login"} and read
## the session key, worlds and characters from the JSON answer.

signal finished(result: Dictionary)

var _http := HTTPRequest.new()


func _ready() -> void:
	_http.timeout = 15.0
	add_child(_http)
	_http.request_completed.connect(_on_completed)


func login(url: String, email: String, password: String, token: String = "") -> void:
	var body := {"type": "login", "email": email, "password": password, "stayloggedin": true}
	if not token.is_empty():
		body["token"] = token
	var headers := PackedStringArray(["Content-Type: application/json", "User-Agent: Mozilla/5.0"])
	_http.cancel_request()
	var err := _http.request(url, headers, HTTPClient.METHOD_POST, JSON.stringify(body))
	if err != OK:
		finished.emit({"ok": false, "error": "Cannot reach login server (%s)" % error_string(err)})


func _on_completed(result: int, code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	finished.emit(parse_response(result, code, body.get_string_from_utf8()))


static func parse_response(result: int, code: int, text: String) -> Dictionary:
	if result != HTTPRequest.RESULT_SUCCESS:
		return {"ok": false, "error": "Login request failed (result %d)" % result}
	# Some servers print warnings before the JSON object.
	var start := text.find("{")
	var data = JSON.parse_string(text.substr(start)) if start >= 0 else null
	if typeof(data) != TYPE_DICTIONARY:
		return {"ok": false, "error": "Invalid login server answer (HTTP %d)" % code}
	if data.has("errorCode") or data.has("errorMessage"):
		return {"ok": false, "error": str(data.get("errorMessage", "Login failed")), "code": data.get("errorCode", 0)}
	var session: Dictionary = data.get("session", {})
	var playdata: Dictionary = data.get("playdata", {})
	var worlds := {}
	for w in playdata.get("worlds", []):
		worlds[int(w.get("id", 0))] = {
			"name": str(w.get("name", "")),
			"host": str(w.get("externaladdressprotected", w.get("externaladdress", "127.0.0.1"))),
			"port": int(w.get("externalportprotected", w.get("externalport", 7172))),
			"pvptype": w.get("pvptype", 0),
		}
	var characters: Array = []
	for c in playdata.get("characters", []):
		var world: Dictionary = worlds.get(int(c.get("worldid", 0)), {"name": "", "host": "127.0.0.1", "port": 7172})
		characters.append({
			"name": str(c.get("name", "")),
			"level": int(c.get("level", 0)),
			"vocation": str(c.get("vocation", "")),
			"world": world["name"],
			"host": world["host"],
			"port": world["port"],
			"outfit": int(c.get("outfitid", 0)),
		})
	return {
		"ok": true,
		"session_key": str(session.get("sessionkey", "")),
		"premium_until": int(session.get("premiumuntil", 0)),
		"characters": characters,
	}
