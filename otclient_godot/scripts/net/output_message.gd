class_name OutputMessage
extends RefCounted
## Little-endian packet body builder. Framing (padding, XTEA, sequence, size) is
## applied by Connection when the message is sent.

var data := PackedByteArray()


func size() -> int:
	return data.size()


func add_u8(v: int) -> OutputMessage:
	data.append(v & 0xFF)
	return self


func add_u16(v: int) -> OutputMessage:
	data.append(v & 0xFF)
	data.append((v >> 8) & 0xFF)
	return self


func add_u32(v: int) -> OutputMessage:
	for i in 4:
		data.append((v >> (8 * i)) & 0xFF)
	return self


func add_u64(v: int) -> OutputMessage:
	for i in 8:
		data.append((v >> (8 * i)) & 0xFF)
	return self


func add_bytes(bytes: PackedByteArray) -> OutputMessage:
	data.append_array(bytes)
	return self


func add_string(s: String) -> OutputMessage:
	var bytes := latin1(s)
	add_u16(bytes.size())
	data.append_array(bytes)
	return self


func add_position(p: Vector3i) -> OutputMessage:
	add_u16(p.x)
	add_u16(p.y)
	add_u8(p.z)
	return self


func add_padding(count: int, value: int = 0) -> OutputMessage:
	for i in count:
		data.append(value)
	return self


## Tibia servers expect Latin-1 text; characters outside it become '?'.
static func latin1(s: String) -> PackedByteArray:
	var out := PackedByteArray()
	out.resize(s.length())
	for i in s.length():
		var c := s.unicode_at(i)
		out[i] = c if c < 256 else 0x3F
	return out
