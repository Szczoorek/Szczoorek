class_name ProtobufReader
extends RefCounted
## Minimal protobuf wire-format reader (proto2), enough to decode
## appearances.dat without generated code. Sub-messages share the buffer.

var buf: PackedByteArray
var pos: int
var end: int
var field := 0
var wire := 0


func _init(data: PackedByteArray, start: int = 0, stop: int = -1) -> void:
	buf = data
	pos = start
	end = data.size() if stop < 0 else stop


## Advances to the next field; returns false at the end of the message.
func next_field() -> bool:
	if pos >= end:
		return false
	var tag := read_varint()
	field = tag >> 3
	wire = tag & 7
	return true


func read_varint() -> int:
	var result := 0
	var shift := 0
	while pos < end:
		var b := buf[pos]
		pos += 1
		result |= (b & 0x7F) << shift
		if b < 0x80:
			return result
		shift += 7
	return result


func read_bool() -> bool:
	return read_varint() != 0


## Varint interpreted as signed 32-bit (enums such as ANIMATION_LOOP_TYPE = -1).
func read_int32() -> int:
	var v := read_varint() & 0xFFFFFFFF
	return v - 0x100000000 if v >= 0x80000000 else v


func read_bytes() -> PackedByteArray:
	var n := read_varint()
	var s := buf.slice(pos, pos + n)
	pos += n
	return s


func read_string() -> String:
	return read_bytes().get_string_from_utf8()


func read_message() -> ProtobufReader:
	var n := read_varint()
	var sub := ProtobufReader.new(buf, pos, pos + n)
	pos += n
	return sub


## Reads a repeated uint32 field that may be packed (wire 2) or not (wire 0).
func read_uint32_list(into: PackedInt64Array) -> void:
	if wire == 2:
		var n := read_varint()
		var stop := pos + n
		while pos < stop:
			into.append(read_varint())
	else:
		into.append(read_varint())


func skip_field() -> void:
	match wire:
		0:
			read_varint()
		1:
			pos += 8
		2:
			pos += read_varint()
		5:
			pos += 4
		_:
			push_warning("ProtobufReader: unsupported wire type %d" % wire)
			pos = end
