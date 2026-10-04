class_name SpriteSheets
extends RefCounted
## 12.x+ sprite storage: 384x384 BMP sheets compressed with LZMA behind a
## CipSoft header, listed in catalog-content.json. Sheets are loaded lazily on
## a worker thread. Lookup order per sheet:
##   1. <assets>/<file>.png            (pre-converted by tools/convert_sprites.py)
##   2. user://sprite_cache/<file>.png (written after an in-engine decode)
##   3. <assets>/<file>                (LZMA, decoded with LzmaDecoder)

const SHEET_SIZE := 384
## Sprite pixel sizes by SpriteLayout id (OTClient SpriteSheet::getSpriteSize).
const LAYOUT_SIZES := [
	Vector2i(32, 32), Vector2i(32, 64), Vector2i(64, 32), Vector2i(64, 64),
	Vector2i(32, 96), Vector2i(32, 128), Vector2i(32, 192), Vector2i(32, 384),
	Vector2i(64, 96), Vector2i(64, 128), Vector2i(64, 192), Vector2i(64, 384),
	Vector2i(96, 32), Vector2i(96, 64), Vector2i(96, 96), Vector2i(96, 128),
	Vector2i(96, 192), Vector2i(96, 384), Vector2i(128, 32), Vector2i(128, 64),
	Vector2i(128, 96), Vector2i(128, 128), Vector2i(128, 192), Vector2i(128, 384),
	Vector2i(192, 32), Vector2i(192, 64), Vector2i(192, 96), Vector2i(192, 128),
	Vector2i(192, 192), Vector2i(192, 384), Vector2i(384, 32), Vector2i(384, 64),
	Vector2i(384, 96), Vector2i(384, 128), Vector2i(384, 192), Vector2i(384, 384),
]
const CACHE_DIR := "user://sprite_cache"
const MAX_PARALLEL_LOADS := 4

class Sheet:
	var first := 0
	var last := 0
	var layout := 0
	var file := ""
	var sprite_size := Vector2i(32, 32)
	var image: Image
	var texture: ImageTexture
	var loading := false
	var failed := false

	func columns() -> int:
		return SHEET_SIZE / sprite_size.x

var base_path := ""
var sheets: Array[Sheet] = []
var _firsts := PackedInt64Array()
var _pending: Array[Sheet] = []
var _running := {}   # task id -> Sheet
var _mutex := Mutex.new()
var _done: Array = []  # [Sheet, Image] pairs finished on worker threads


func add_sheet(first: int, last: int, layout: int, file: String) -> void:
	var s := Sheet.new()
	s.first = first
	s.layout = layout
	s.file = file
	s.sprite_size = LAYOUT_SIZES[layout] if layout >= 0 and layout < LAYOUT_SIZES.size() else Vector2i(32, 32)
	var capacity := (SHEET_SIZE / s.sprite_size.x) * (SHEET_SIZE / s.sprite_size.y)
	s.last = mini(last, first + capacity - 1)
	sheets.append(s)


func finalize() -> void:
	sheets.sort_custom(func(a: Sheet, b: Sheet) -> bool: return a.first < b.first)
	_firsts.clear()
	for s in sheets:
		_firsts.append(s.first)


func find_sheet(sprite_id: int) -> Sheet:
	if sprite_id <= 0 or sheets.is_empty():
		return null
	var i := _firsts.bsearch(sprite_id, false) - 1
	if i < 0 or i >= sheets.size():
		return null
	var s := sheets[i]
	return s if sprite_id <= s.last else null


func sprite_size(sprite_id: int) -> Vector2i:
	var s := find_sheet(sprite_id)
	return s.sprite_size if s else Vector2i(32, 32)


## Returns the region of `sprite_id` inside its sheet texture, starting a
## background load when needed. Returns an empty Rect2i while not available.
func sprite_region(sprite_id: int) -> Rect2i:
	var s := find_sheet(sprite_id)
	if s == null:
		return Rect2i()
	var off := sprite_id - s.first
	var cols := s.columns()
	return Rect2i((off % cols) * s.sprite_size.x, (off / cols) * s.sprite_size.y, s.sprite_size.x, s.sprite_size.y)


func sheet_texture(sprite_id: int) -> Texture2D:
	var s := find_sheet(sprite_id)
	if s == null or s.failed:
		return null
	if s.texture:
		return s.texture
	_request(s)
	return null


func sheet_image(sprite_id: int) -> Image:
	var s := find_sheet(sprite_id)
	if s == null or s.failed:
		return null
	if s.image:
		return s.image
	_request(s)
	return null


## Loads the sheet synchronously (tools, tests, outfit previews).
func load_now(sprite_id: int) -> bool:
	var s := find_sheet(sprite_id)
	if s == null:
		return false
	if s.image == null and not s.failed:
		_finish(s, load_sheet_image(base_path, s.file))
	return s.image != null


func _request(s: Sheet) -> void:
	if s.loading:
		return
	s.loading = true
	_pending.append(s)


## Call once per frame: starts queued loads and uploads finished sheets.
## Returns true when at least one sheet became available.
func process() -> bool:
	var changed := false
	_mutex.lock()
	var done := _done
	_done = []
	_mutex.unlock()
	for pair in done:
		_finish(pair[0], pair[1])
		changed = true
	for task_id in _running.keys():
		if WorkerThreadPool.is_task_completed(task_id):
			WorkerThreadPool.wait_for_task_completion(task_id)
			_running.erase(task_id)
	while not _pending.is_empty() and _running.size() < MAX_PARALLEL_LOADS:
		var s: Sheet = _pending.pop_front()
		var path := base_path
		var task_id := WorkerThreadPool.add_task(_load_task.bind(s, path), false, "sprite sheet " + s.file)
		_running[task_id] = s
	return changed


func _load_task(s: Sheet, path: String) -> void:
	var img := load_sheet_image(path, s.file)
	_mutex.lock()
	_done.append([s, img])
	_mutex.unlock()


func _finish(s: Sheet, img: Image) -> void:
	s.loading = false
	if img == null:
		s.failed = true
		push_warning("SpriteSheets: cannot load sheet " + s.file)
		return
	s.image = img
	s.texture = ImageTexture.create_from_image(img)


func is_busy() -> bool:
	return not _pending.is_empty() or not _running.is_empty()


static func load_sheet_image(path: String, file: String) -> Image:
	var png := path.path_join(file + ".png")
	if FileAccess.file_exists(png):
		var img := Image.load_from_file(png)
		if img:
			img.convert(Image.FORMAT_RGBA8)
			return img
	var cached := CACHE_DIR.path_join(file + ".png")
	if FileAccess.file_exists(cached):
		var img := Image.load_from_file(cached)
		if img:
			return img
	var raw := FileAccess.get_file_as_bytes(path.path_join(file))
	if raw.is_empty():
		return null
	var img := decode_cip_sheet(raw)
	if img:
		DirAccess.make_dir_recursive_absolute(CACHE_DIR)
		img.save_png(cached)
	return img


## Decodes a CipSoft *.bmp.lzma sheet into an RGBA image.
static func decode_cip_sheet(raw: PackedByteArray) -> Image:
	# Header: zero padding, 5 constant bytes (70 0A FA 80 24), 7-bit encoded
	# size, then the LZMA properties (lc/lp/pb byte, u32 dictionary size,
	# u64 compressed size) and the raw LZMA stream.
	var p := 0
	while p < raw.size() and raw[p] == 0:
		p += 1
	p += 5
	while p < raw.size() and (raw[p] & 0x80) != 0:
		p += 1
	p += 1
	if p + 13 > raw.size():
		return null
	var props := raw[p]
	var lc := props % 9
	var rem := props / 9
	var lp := rem % 5
	var pb := rem / 5
	var dict_size := raw.decode_u32(p + 1)
	p += 13
	var bmp := LzmaDecoder.decode(raw, p, lc, lp, pb, dict_size)
	return bmp_to_image(bmp)


## Converts the 32-bit bottom-up BGRA bitmap inside a sheet to RGBA, turning
## magenta (FF00FF) into transparent pixels like OTClient does.
static func bmp_to_image(bmp: PackedByteArray) -> Image:
	if bmp.size() < 54:
		return null
	var offset := bmp.decode_u32(10)
	var width := bmp.decode_s32(18)
	var height := absi(bmp.decode_s32(22))
	var bottom_up := bmp.decode_s32(22) > 0
	var stride := width * 4
	if width <= 0 or offset + stride * height > bmp.size():
		return null
	var out := PackedByteArray()
	out.resize(stride * height)
	for y in height:
		var src_row := offset + (height - 1 - y if bottom_up else y) * stride
		var dst_row := y * stride
		for x in width:
			var si := src_row + x * 4
			var di := dst_row + x * 4
			var b := bmp[si]
			var g := bmp[si + 1]
			var r := bmp[si + 2]
			if r == 0xFF and g == 0 and b == 0xFF:
				continue  # stays transparent black
			out[di] = r
			out[di + 1] = g
			out[di + 2] = b
			out[di + 3] = bmp[si + 3]
	return Image.create_from_data(width, height, false, Image.FORMAT_RGBA8, out)
