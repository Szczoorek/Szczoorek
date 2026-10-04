extends SceneTree
## Headless unit tests. Run from the project folder:
##   python3 tests/gen_vectors.py
##   godot --headless -s tests/run_tests.gd

var _failures := 0
var _checks := 0


func _initialize() -> void:
	var f := FileAccess.open("res://tests/vectors.json", FileAccess.READ)
	if f == null:
		printerr("missing tests/vectors.json, run tests/gen_vectors.py first")
		quit(2)
		return
	var v: Dictionary = JSON.parse_string(f.get_as_text())
	_test_messages()
	_test_xtea(v)
	_test_rsa(v)
	_test_inflate(v)
	_test_lzma(v)
	_test_protobuf()
	_test_framing()
	_test_assets()
	print("%d checks, %d failures" % [_checks, _failures])
	quit(1 if _failures > 0 else 0)


func check(cond: bool, what: String) -> void:
	_checks += 1
	if not cond:
		_failures += 1
		printerr("FAIL: " + what)


func _test_messages() -> void:
	var out := OutputMessage.new()
	out.add_u8(0xAB).add_u16(0x1234).add_u32(0xDEADBEEF).add_u64(0x0102030405060708).add_string("Rat").add_position(Vector3i(32000, 31000, 7))
	var inp := InputMessage.new(out.data)
	check(inp.get_u8() == 0xAB, "u8")
	check(inp.get_u16() == 0x1234, "u16")
	check(inp.get_u32() == 0xDEADBEEF, "u32")
	check(inp.get_u64() == 0x0102030405060708, "u64")
	check(inp.get_string() == "Rat", "string")
	check(inp.get_position() == Vector3i(32000, 31000, 7), "position")
	check(inp.eof() and not inp.overflow, "eof")
	inp.get_u32()
	check(inp.overflow, "overflow flagged")
	# Tibia double: precision 2, value 1.5 -> 150 + INT32_MAX
	var d := OutputMessage.new().add_u8(2).add_u32(150 + 0x7FFFFFFF)
	check(is_equal_approx(InputMessage.new(d.data).get_double(), 1.5), "double")


func _test_xtea(v: Dictionary) -> void:
	var key := PackedInt64Array(v["xtea_key"])
	var data := hex(v["xtea_plain"])
	Xtea.encrypt(data, key)
	check(data == hex(v["xtea_cipher"]), "xtea encrypt matches reference")
	check(Xtea.decrypt(data, key), "xtea decrypt ok")
	check(data == hex(v["xtea_plain"]), "xtea roundtrip")


func _test_rsa(v: Dictionary) -> void:
	var rsa := Rsa.new()
	check(rsa.byte_size == 128, "rsa key is 1024 bits")
	var block := hex(v["rsa_in"])
	var t := Time.get_ticks_msec()
	rsa.encrypt_block(block, 0)
	print("rsa encrypt took %d ms" % (Time.get_ticks_msec() - t))
	check(block == hex(v["rsa_out"]), "rsa encrypt matches python pow()")
	check(Rsa.to_decimal(Rsa.from_decimal(Rsa.OTSERV_N)) == Rsa.OTSERV_N, "bigint decimal roundtrip")


func _test_inflate(v: Dictionary) -> void:
	var plain := hex(v["plain"])
	check(Inflate.decompress(hex(v["deflate_fixed"])) == plain.slice(0, 200), "inflate fixed huffman")
	check(Inflate.decompress(hex(v["deflate_stored"])) == plain.slice(0, 500), "inflate stored")
	var t := Time.get_ticks_msec()
	check(Inflate.decompress(hex(v["deflate_dynamic"])) == plain, "inflate dynamic huffman")
	print("inflate %d bytes took %d ms" % [plain.size(), Time.get_ticks_msec() - t])
	check(Inflate.decompress(hex(v["deflate_sync"])) == plain, "inflate sync flush")


func _test_lzma(v: Dictionary) -> void:
	var p: Array = v["lzma_props"]
	var plain := hex(v["plain"])
	var t := Time.get_ticks_msec()
	var out := LzmaDecoder.decode(hex(v["lzma_raw"]), 0, p[0], p[1], p[2], p[3])
	print("lzma %d bytes took %d ms" % [plain.size(), Time.get_ticks_msec() - t])
	check(out == plain, "lzma raw decode (end marker)")
	out = LzmaDecoder.decode(hex(v["lzma_raw"]), 0, p[0], p[1], p[2], p[3], plain.size())
	check(out == plain, "lzma raw decode (known size)")


func _test_protobuf() -> void:
	# message { 1: varint 300, 2: bytes "hi", 3: { 1: 7 }, 4: fixed32 5 }
	var data := PackedByteArray([0x08, 0xAC, 0x02, 0x12, 0x02, 0x68, 0x69, 0x1A, 0x02, 0x08, 0x07, 0x25, 5, 0, 0, 0])
	var r := ProtobufReader.new(data)
	check(r.next_field() and r.field == 1 and r.read_varint() == 300, "pb varint")
	check(r.next_field() and r.field == 2 and r.read_bytes().get_string_from_utf8() == "hi", "pb bytes")
	check(r.next_field() and r.field == 3, "pb nested tag")
	var sub := r.read_message()
	check(sub.next_field() and sub.field == 1 and sub.read_varint() == 7, "pb nested value")
	check(r.next_field() and r.field == 4, "pb fixed32 tag")
	r.skip_field()
	check(not r.next_field(), "pb end")


func _test_framing() -> void:
	# Client -> server frame, then decode it with the server-side rules.
	var key := PackedInt64Array([1, 2, 3, 4])
	var body := OutputMessage.new().add_u8(0x96).add_u8(1).add_string("hello world")
	var frame := Connection.frame_packet(body.data, key, 7)
	var size_blocks := frame.decode_u16(0)
	check(frame.size() == 2 + size_blocks * 8 + 4, "frame size header counts 8-byte blocks")
	check(frame.decode_u32(2) == 7, "frame sequence number")
	var enc := frame.slice(6)
	Xtea.decrypt(enc, key)
	var padding := enc[0]
	check(enc.slice(1, enc.size() - padding) == body.data, "frame padding byte + payload")
	# Server -> client: same layout, read back through the client decoder.
	var parsed := Connection.unframe_packet(frame.slice(2), key, true)
	check(parsed.size() == 1 and parsed[0] == body.data, "unframe matches payload")
	# Compressed packet (sequence bit 31 set).
	var plain := PackedByteArray()
	for i in 600:
		plain.append(i % 7)
	var comp := Connection.frame_packet(_deflate_stored(plain), key, 0x80000003)
	parsed = Connection.unframe_packet(comp.slice(2), key, true)
	check(parsed.size() == 1 and parsed[0] == plain, "unframe compressed payload")


func _test_assets() -> void:
	var dir := "res://tests/fixture_assets"
	if not FileAccess.file_exists(dir.path_join("catalog-content.json")):
		print("skipping asset tests (run tools/make_test_assets.py tests/fixture_assets)")
		return
	var assets = load("res://autoload/assets.gd").new()
	check(assets.load_assets(ProjectSettings.globalize_path(dir)), "assets load: " + str(assets.error))
	var grass: ThingType = assets.get_item(100)
	check(grass != null and grass.is_ground() and grass.ground_speed == 150, "grass is ground with speed 150")
	var wall: ThingType = assets.get_item(102)
	check(wall != null and wall.is_on_bottom() and wall.is_not_walkable(), "wall flags")
	var tree: ThingType = assets.get_item(103)
	check(tree != null and tree.size == Vector2i(2, 2) and tree.displacement == Vector2i(8, 8), "tree is 2x2 with shift")
	check(assets.get_item(104).is_stackable(), "coin stackable")
	var torch: ThingType = assets.get_item(105)
	check(torch.phases == 2 and torch.light_intensity == 6 and torch.light_color == 206, "torch animation and light")
	var human: ThingType = assets.get_outfit(128)
	check(human != null and human.pattern_x == 4 and human.layers == 2 and human.phases == 3, "outfit patterns/phases")
	check(human.groups.size() == 2 and human.group_start(1) == 1 and human.group_phase_count(1) == 2, "outfit frame groups")
	check(assets.asset_identifier == "synthetic-test-assets", "asset identifier")
	# In-engine LZMA decode must match the Python-converted PNG.
	var raw := FileAccess.get_file_as_bytes(dir.path_join("sprites-0.bmp.lzma"))
	var t := Time.get_ticks_msec()
	var decoded := SpriteSheets.decode_cip_sheet(raw)
	print("sheet decode took %d ms" % (Time.get_ticks_msec() - t))
	var png := Image.load_from_file(ProjectSettings.globalize_path(dir.path_join("sprites-0.bmp.lzma.png")))
	png.convert(Image.FORMAT_RGBA8)
	check(decoded != null and decoded.get_data() == png.get_data(), "lzma sheet decode matches python PNG")
	check(assets.sprites.load_now(1) and assets.sprites.sprite_region(2) == Rect2i(32, 0, 32, 32), "sprite region lookup")
	check(assets.sprites.sprite_region(145) == Rect2i(0, 0, 64, 64), "64x64 sheet region")
	assets.free()


## Minimal raw-deflate "stored" encoder for the framing test.
func _deflate_stored(data: PackedByteArray) -> PackedByteArray:
	var out := PackedByteArray([1, data.size() & 0xFF, data.size() >> 8, ~data.size() & 0xFF, (~data.size() >> 8) & 0xFF])
	out.append_array(data)
	return out


static func hex(s: String) -> PackedByteArray:
	return s.hex_decode()
