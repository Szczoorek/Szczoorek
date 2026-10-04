extends Node
## Client version, server endpoints and asset location. Values are persisted
## to user://settings.cfg by the login screen.

## Tibia client version emulated by this port (15.25).
const CLIENT_VERSION := 1525
## Protocol version sent in the login packet (OTClient sends the client version).
const PROTOCOL_VERSION := 1525
## OTClient OS ids make Canary enable sequenced packets; 11 = OTClient Windows.
const OS_ID := 11

var login_url := "http://127.0.0.1/login.php"
var account := ""
var remember_password := false
var password := ""
## Folder holding catalog-content.json, appearances*.dat and the sprite sheets
## (the "assets" folder of a Tibia 15.25 client install).
var assets_path := "user://assets"
var rsa_modulus := Rsa.OTSERV_N
var rsa_exponent := Rsa.DEFAULT_E

const SETTINGS_PATH := "user://settings.cfg"


func _ready() -> void:
	load_settings()


func load_settings() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(SETTINGS_PATH) != OK:
		return
	login_url = cfg.get_value("login", "url", login_url)
	account = cfg.get_value("login", "account", account)
	remember_password = cfg.get_value("login", "remember_password", false)
	password = cfg.get_value("login", "password", "") if remember_password else ""
	assets_path = cfg.get_value("assets", "path", assets_path)
	rsa_modulus = cfg.get_value("crypto", "rsa_modulus", rsa_modulus)


func save_settings() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("login", "url", login_url)
	cfg.set_value("login", "account", account)
	cfg.set_value("login", "remember_password", remember_password)
	cfg.set_value("login", "password", password if remember_password else "")
	cfg.set_value("assets", "path", assets_path)
	cfg.set_value("crypto", "rsa_modulus", rsa_modulus)
	cfg.save(SETTINGS_PATH)
