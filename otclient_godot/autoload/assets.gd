extends Node
## Loads the Tibia 15.x client assets: catalog-content.json, appearances.dat
## and the LZMA sprite sheets (OTClient ThingTypeManager::loadAppearances).

signal sheets_updated

var loaded := false
var error := ""
var path := ""
## Sent in the game login packet (contents of assets.json.sha256).
var asset_identifier := "appearancesHash"
var sprites := SpriteSheets.new()
var items: Array = []
var outfits: Array = []
var effects: Array = []
var missiles: Array = []


func load_assets(assets_path: String) -> bool:
	loaded = false
	error = ""
	path = assets_path
	items = []
	outfits = []
	effects = []
	missiles = []
	sprites = SpriteSheets.new()
	sprites.base_path = assets_path

	var catalog_text := FileAccess.get_file_as_string(assets_path.path_join("catalog-content.json"))
	if catalog_text.is_empty():
		error = "catalog-content.json not found in " + assets_path
		return false
	var catalog = JSON.parse_string(catalog_text)
	if typeof(catalog) != TYPE_ARRAY:
		error = "catalog-content.json is not a JSON array"
		return false

	var appearances_file := ""
	for entry in catalog:
		if typeof(entry) != TYPE_DICTIONARY:
			continue
		match entry.get("type", ""):
			"appearances":
				appearances_file = entry.get("file", "")
			"sprite":
				sprites.add_sheet(int(entry["firstspriteid"]), int(entry["lastspriteid"]), int(entry.get("spritetype", 0)), entry["file"])
	sprites.finalize()
	if appearances_file.is_empty():
		error = "catalog-content.json has no appearances entry"
		return false

	var data := FileAccess.get_file_as_bytes(assets_path.path_join(appearances_file))
	if data.is_empty():
		error = "cannot read " + appearances_file
		return false
	var t := Time.get_ticks_msec()
	var lists := AppearancesLoader.load_appearances(data, sprites.sprite_size)
	items = lists[0]
	outfits = lists[1]
	effects = lists[2]
	missiles = lists[3]
	print("Assets: %d items, %d outfits, %d effects, %d missiles, %d sheets (%d ms)" % [
		items.size(), outfits.size(), effects.size(), missiles.size(), sprites.sheets.size(), Time.get_ticks_msec() - t])

	var sha := FileAccess.get_file_as_string(assets_path.path_join("assets.json.sha256")).strip_edges()
	if not sha.is_empty():
		asset_identifier = sha
	loaded = true
	return true


func _process(_delta: float) -> void:
	if loaded and sprites.process():
		sheets_updated.emit()


func get_item(id: int) -> ThingType:
	return items[id] if id > 0 and id < items.size() else null


func get_outfit(id: int) -> ThingType:
	return outfits[id] if id > 0 and id < outfits.size() else null


func get_effect(id: int) -> ThingType:
	return effects[id] if id > 0 and id < effects.size() else null


func get_missile(id: int) -> ThingType:
	return missiles[id] if id > 0 and id < missiles.size() else null
