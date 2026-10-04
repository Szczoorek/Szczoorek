class_name LzmaDecoder
extends RefCounted
## Raw LZMA1 decoder (port of the LZMA SDK reference decoder, LzmaSpec.cpp).
## Used to unpack the CipSoft sprite sheets (*.bmp.lzma) shipped with 12.x+
## clients. It is written for correctness rather than speed; decoded sheets
## are cached as PNG by SpriteSheets so each sheet is decoded once.

const TOP := 1 << 24
const MASK32 := 0xFFFFFFFF
const NUM_STATES := 12
const POS_BITS_MAX := 4
const END_POS_MODEL_INDEX := 14
const NUM_FULL_DISTANCES := 1 << (END_POS_MODEL_INDEX >> 1)
const MATCH_MIN_LEN := 2

var _in: PackedByteArray
var _ip := 0
var _range := 0
var _code := 0

var _out := PackedByteArray()
var _out_len := 0

var _lit: PackedInt32Array
var _pos_slot: PackedInt32Array   # 4 * 64
var _pos_dec: PackedInt32Array    # 1 + NUM_FULL_DISTANCES - END_POS_MODEL_INDEX
var _align: PackedInt32Array      # 16
var _is_match: PackedInt32Array
var _is_rep: PackedInt32Array
var _is_rep_g0: PackedInt32Array
var _is_rep_g1: PackedInt32Array
var _is_rep_g2: PackedInt32Array
var _is_rep0_long: PackedInt32Array
# Length decoders: [choice, choice2, low(16*8), mid(16*8), high(256)] flattened.
var _len_dec: PackedInt32Array
var _rep_len_dec: PackedInt32Array

var error := ""


## Decodes a raw LZMA1 stream starting at `offset`. Decoding stops at the end
## marker or once `out_size` bytes were produced (when out_size > 0).
static func decode(data: PackedByteArray, offset: int, lc: int, lp: int, pb: int, dict_size: int, out_size: int = 0) -> PackedByteArray:
	var d := LzmaDecoder.new()
	return d._run(data, offset, lc, lp, pb, dict_size, out_size)


static func _probs(n: int) -> PackedInt32Array:
	var p := PackedInt32Array()
	p.resize(n)
	p.fill(1024)
	return p


func _run(data: PackedByteArray, offset: int, lc: int, lp: int, pb: int, dict_size: int, out_size: int) -> PackedByteArray:
	_in = data
	_ip = offset
	_lit = _probs(0x300 << (lc + lp))
	_pos_slot = _probs(4 << 6)
	_pos_dec = _probs(1 + NUM_FULL_DISTANCES - END_POS_MODEL_INDEX)
	_align = _probs(16)
	_is_match = _probs(NUM_STATES << POS_BITS_MAX)
	_is_rep = _probs(NUM_STATES)
	_is_rep_g0 = _probs(NUM_STATES)
	_is_rep_g1 = _probs(NUM_STATES)
	_is_rep_g2 = _probs(NUM_STATES)
	_is_rep0_long = _probs(NUM_STATES << POS_BITS_MAX)
	_len_dec = _probs(2 + 128 + 128 + 256)
	_rep_len_dec = _probs(2 + 128 + 128 + 256)

	_out.resize(out_size if out_size > 0 else maxi(1 << 16, data.size() * 8))
	_out_len = 0

	# Range decoder init: first byte is always 0, then 4 bytes of code.
	if _ip + 5 > _in.size():
		error = "truncated stream"
		return PackedByteArray()
	_ip += 1
	_range = MASK32
	_code = 0
	for i in 4:
		_code = (_code << 8) | _in[_ip]
		_ip += 1

	var lit_pos_mask := (1 << lp) - 1
	var pos_mask := (1 << pb) - 1
	var state := 0
	var rep0 := 0
	var rep1 := 0
	var rep2 := 0
	var rep3 := 0
	var size_known := out_size > 0
	if dict_size < 4096:
		dict_size = 4096

	while true:
		if size_known and _out_len >= out_size:
			break
		if _ip > _in.size() + 4:
			error = "input overrun"
			break
		var pos_state := _out_len & pos_mask
		if _bit(_is_match, (state << POS_BITS_MAX) + pos_state) == 0:
			# literal
			var prev := _out[_out_len - 1] if _out_len > 0 else 0
			var base := 0x300 * ((((_out_len & lit_pos_mask) << lc) + (prev >> (8 - lc))))
			var symbol := 1
			if state >= 7:
				var match_byte := _out[_out_len - rep0 - 1]
				while symbol < 0x100:
					var match_bit := (match_byte >> 7) & 1
					match_byte <<= 1
					var b := _bit(_lit, base + ((1 + match_bit) << 8) + symbol)
					symbol = (symbol << 1) | b
					if match_bit != b:
						break
			while symbol < 0x100:
				symbol = (symbol << 1) | _bit(_lit, base + symbol)
			_put(symbol - 0x100)
			state = 0 if state < 4 else (state - 3 if state < 10 else state - 6)
			continue

		var length := 0
		if _bit(_is_rep, state) != 0:
			if _out_len == 0:
				error = "rep match on empty window"
				break
			if _bit(_is_rep_g0, state) == 0:
				if _bit(_is_rep0_long, (state << POS_BITS_MAX) + pos_state) == 0:
					state = 9 if state < 7 else 11
					_put(_out[_out_len - rep0 - 1])
					continue
			else:
				var dist := 0
				if _bit(_is_rep_g1, state) == 0:
					dist = rep1
				else:
					if _bit(_is_rep_g2, state) == 0:
						dist = rep2
					else:
						dist = rep3
						rep3 = rep2
					rep2 = rep1
				rep1 = rep0
				rep0 = dist
			length = _len(_rep_len_dec, pos_state)
			state = 8 if state < 7 else 11
		else:
			rep3 = rep2
			rep2 = rep1
			rep1 = rep0
			length = _len(_len_dec, pos_state)
			state = 7 if state < 7 else 10
			rep0 = _distance(length)
			if rep0 == MASK32:
				break  # end marker
			if rep0 >= dict_size or rep0 >= _out_len:
				error = "invalid distance"
				break
		length += MATCH_MIN_LEN
		if size_known and _out_len + length > out_size:
			length = out_size - _out_len
		var src := _out_len - rep0 - 1
		if _out_len + length > _out.size():
			_out.resize(maxi(_out.size() * 2, _out_len + length))
		for i in length:
			_out[_out_len] = _out[src + i]
			_out_len += 1

	if not error.is_empty():
		push_warning("LzmaDecoder: " + error)
	_out.resize(_out_len)
	return _out


func _put(b: int) -> void:
	if _out_len >= _out.size():
		_out.resize(_out.size() * 2)
	_out[_out_len] = b
	_out_len += 1


func _next_byte() -> int:
	if _ip < _in.size():
		var b := _in[_ip]
		_ip += 1
		return b
	_ip += 1
	return 0


func _bit(probs: PackedInt32Array, i: int) -> int:
	var p := probs[i]
	var bound := (_range >> 11) * p
	var b := 0
	if _code < bound:
		probs[i] = p + ((2048 - p) >> 5)
		_range = bound
	else:
		probs[i] = p - (p >> 5)
		_code -= bound
		_range -= bound
		b = 1
	if _range < TOP:
		_range = (_range << 8) & MASK32
		_code = ((_code << 8) | _next_byte()) & MASK32
	return b


func _direct_bits(n: int) -> int:
	var res := 0
	for i in n:
		_range >>= 1
		var b := 0
		if _code >= _range:
			_code -= _range
			b = 1
		res = (res << 1) | b
		if _range < TOP:
			_range = (_range << 8) & MASK32
			_code = ((_code << 8) | _next_byte()) & MASK32
	return res


func _tree(probs: PackedInt32Array, base: int, num_bits: int) -> int:
	var m := 1
	for i in num_bits:
		m = (m << 1) + _bit(probs, base + m)
	return m - (1 << num_bits)


func _tree_reverse(probs: PackedInt32Array, base: int, num_bits: int) -> int:
	var m := 1
	var symbol := 0
	for i in num_bits:
		var b := _bit(probs, base + m)
		m = (m << 1) + b
		symbol |= b << i
	return symbol


## Length decoder layout: [0]=choice, [1]=choice2, [2..130)=low, [130..258)=mid, [258..514)=high.
func _len(probs: PackedInt32Array, pos_state: int) -> int:
	if _bit(probs, 0) == 0:
		return _tree(probs, 2 + (pos_state << 3), 3)
	if _bit(probs, 1) == 0:
		return 8 + _tree(probs, 130 + (pos_state << 3), 3)
	return 16 + _tree(probs, 258, 8)


func _distance(length: int) -> int:
	var len_state := mini(length, 3)
	var pos_slot := _tree(_pos_slot, len_state << 6, 6)
	if pos_slot < 4:
		return pos_slot
	var num_direct := (pos_slot >> 1) - 1
	var dist := (2 | (pos_slot & 1)) << num_direct
	if pos_slot < END_POS_MODEL_INDEX:
		dist += _tree_reverse(_pos_dec, dist - pos_slot, num_direct)
	else:
		dist += _direct_bits(num_direct - 4) << 4
		dist += _tree_reverse(_align, 0, 4)
	return dist & MASK32
