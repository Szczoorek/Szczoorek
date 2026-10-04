class_name InputMessage
extends RefCounted
## Little-endian reader over a received packet, mirroring OTClient's InputMessage.

var buffer: PackedByteArray
var pos: int = 0


func _init(data: PackedByteArray = PackedByteArray(), start: int = 0) -> void:
	buffer = data
	pos = start


func size() -> int:
	return buffer.size()


func unread_size() -> int:
	return buffer.size() - pos


func eof() -> bool:
	return pos >= buffer.size()


func can_read(bytes: int) -> bool:
	return pos + bytes <= buffer.size()


func get_u8() -> int:
	if not can_read(1):
		_fail(1)
		return 0
	var v := buffer[pos]
	pos += 1
	return v


func peek_u8() -> int:
	return buffer[pos] if can_read(1) else 0


func get_u16() -> int:
	if not can_read(2):
		_fail(2)
		return 0
	var v := buffer.decode_u16(pos)
	pos += 2
	return v


func peek_u16() -> int:
	return buffer.decode_u16(pos) if can_read(2) else 0


func get_u32() -> int:
	if not can_read(4):
		_fail(4)
		return 0
	var v := buffer.decode_u32(pos)
	pos += 4
	return v


func get_u64() -> int:
	# GDScript ints are signed 64-bit; values above 2^63 wrap, which is fine for ids/xp.
	if not can_read(8):
		_fail(8)
		return 0
	var v := buffer.decode_u64(pos)
	pos += 8
	return v


func get_i8() -> int:
	var v := get_u8()
	return v - 256 if v >= 128 else v


## Tibia "double": u8 precision followed by u32 value biased by INT32_MAX.
func get_double() -> float:
	var precision := get_u8()
	var v := get_u32() - 0x7FFFFFFF
	return float(v) / pow(10.0, precision)


func get_string() -> String:
	var length := get_u16()
	if not can_read(length):
		_fail(length)
		return ""
	var s := buffer.slice(pos, pos + length)
	pos += length
	# Tibia strings are Latin-1; fall back to it when the bytes are not valid UTF-8.
	var utf := s.get_string_from_utf8()
	if utf.is_empty() and length > 0:
		return _latin1(s)
	return utf


func get_bytes(count: int) -> PackedByteArray:
	if not can_read(count):
		_fail(count)
		return PackedByteArray()
	var s := buffer.slice(pos, pos + count)
	pos += count
	return s


func get_position() -> Vector3i:
	var x := get_u16()
	var y := get_u16()
	var z := get_u8()
	return Vector3i(x, y, z)


func skip(count: int) -> void:
	if not can_read(count):
		_fail(count)
		return
	pos += count


## Set when any read overran the buffer; the parser checks it to abandon the packet.
var overflow := false


func _fail(bytes: int) -> void:
	overflow = true
	pos = buffer.size()
	push_warning("InputMessage: tried to read %d bytes past end of %d-byte packet" % [bytes, buffer.size()])


static func _latin1(bytes: PackedByteArray) -> String:
	var out := ""
	for b in bytes:
		out += char(b)
	return out
