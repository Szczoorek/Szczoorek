class_name Inflate
extends RefCounted
## Raw DEFLATE (RFC 1951, no zlib header) decoder. Godot's built-in
## decompression only accepts zlib/gzip-wrapped streams, while Tibia servers
## compress packets with raw deflate (window bits -15).

const LEN_BASE := [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LEN_EXTRA := [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
const DIST_BASE := [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DIST_EXTRA := [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
const CL_ORDER := [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

var _in: PackedByteArray
var _pos := 0
var _bitbuf := 0
var _bitcnt := 0
var _out := PackedByteArray()
var _out_len := 0
var error := ""

static var _fixed_lit: Array
static var _fixed_dist: Array


## Returns the decompressed bytes, or an empty array on error (see `error`).
## A stream that ends without a final block (sync flush) is accepted.
static func decompress(data: PackedByteArray, size_hint: int = 0) -> PackedByteArray:
	var inf := Inflate.new()
	return inf._run(data, size_hint)


func _run(data: PackedByteArray, size_hint: int) -> PackedByteArray:
	_in = data
	_out.resize(maxi(size_hint, data.size() * 4 + 1024))
	var last := false
	while not last:
		if _pos >= _in.size() and _bitcnt < 3:
			break  # sync-flushed stream without final block
		last = _bits(1) == 1
		var type := _bits(2)
		match type:
			0:
				if not _stored():
					return PackedByteArray()
			1:
				if _fixed_lit.is_empty():
					_build_fixed()
				if not _codes(_fixed_lit, _fixed_dist):
					return PackedByteArray()
			2:
				var tables := _dynamic_tables()
				if tables.is_empty():
					return PackedByteArray()
				if not _codes(tables[0], tables[1]):
					return PackedByteArray()
			_:
				error = "invalid block type"
				return PackedByteArray()
		if not error.is_empty():
			return PackedByteArray()
	_out.resize(_out_len)
	return _out


func _bits(need: int) -> int:
	while _bitcnt < need:
		if _pos >= _in.size():
			error = "unexpected end of input"
			return 0
		_bitbuf |= _in[_pos] << _bitcnt
		_pos += 1
		_bitcnt += 8
	var v := _bitbuf & ((1 << need) - 1)
	_bitbuf >>= need
	_bitcnt -= need
	return v


func _emit(b: int) -> void:
	if _out_len >= _out.size():
		_out.resize(_out.size() * 2)
	_out[_out_len] = b
	_out_len += 1


func _stored() -> bool:
	_bitbuf = 0
	_bitcnt = 0
	if _pos + 4 > _in.size():
		error = "truncated stored block"
		return false
	var blen := _in[_pos] | (_in[_pos + 1] << 8)
	var nlen := _in[_pos + 2] | (_in[_pos + 3] << 8)
	_pos += 4
	if blen != (~nlen & 0xFFFF):
		error = "stored block length mismatch"
		return false
	if _pos + blen > _in.size():
		error = "truncated stored block"
		return false
	for i in blen:
		_emit(_in[_pos + i])
	_pos += blen
	return true


## Huffman table as [counts: PackedInt32Array(16), symbols: PackedInt32Array].
static func _build(lengths: PackedInt32Array) -> Array:
	var counts := PackedInt32Array()
	counts.resize(16)
	for l in lengths:
		counts[l] += 1
	counts[0] = 0
	var offs := PackedInt32Array()
	offs.resize(16)
	for i in range(1, 16):
		offs[i] = offs[i - 1] + counts[i - 1]
	var symbols := PackedInt32Array()
	symbols.resize(lengths.size())
	for s in lengths.size():
		if lengths[s] != 0:
			symbols[offs[lengths[s]]] = s
			offs[lengths[s]] += 1
	return [counts, symbols]


func _decode(table: Array) -> int:
	var counts: PackedInt32Array = table[0]
	var symbols: PackedInt32Array = table[1]
	var code := 0
	var first := 0
	var index := 0
	for bitlen in range(1, 16):
		code |= _bits(1)
		if not error.is_empty():
			return -1
		var count := counts[bitlen]
		if code - count < first:
			return symbols[index + (code - first)]
		index += count
		first += count
		first <<= 1
		code <<= 1
	error = "invalid huffman code"
	return -1


func _codes(lit: Array, dist: Array) -> bool:
	while true:
		var sym := _decode(lit)
		if sym < 0:
			return false
		if sym < 256:
			_emit(sym)
		elif sym == 256:
			return true
		else:
			sym -= 257
			if sym >= 29:
				error = "invalid length symbol"
				return false
			var length: int = LEN_BASE[sym] + _bits(LEN_EXTRA[sym])
			var dsym := _decode(dist)
			if dsym < 0 or dsym >= 30:
				error = "invalid distance symbol"
				return false
			var d: int = DIST_BASE[dsym] + _bits(DIST_EXTRA[dsym])
			if d > _out_len:
				error = "distance too far back"
				return false
			for i in length:
				_emit(_out[_out_len - d])
		if not error.is_empty():
			return false
	return true


func _dynamic_tables() -> Array:
	var nlen := _bits(5) + 257
	var ndist := _bits(5) + 1
	var ncode := _bits(4) + 4
	var lengths := PackedInt32Array()
	lengths.resize(19)
	for i in ncode:
		lengths[CL_ORDER[i]] = _bits(3)
	var cl_table := _build(lengths)
	var all := PackedInt32Array()
	all.resize(nlen + ndist)
	var idx := 0
	while idx < nlen + ndist:
		var sym := _decode(cl_table)
		if sym < 0:
			return []
		if sym < 16:
			all[idx] = sym
			idx += 1
		else:
			var prev := 0
			var rep := 0
			if sym == 16:
				if idx == 0:
					error = "repeat with no previous length"
					return []
				prev = all[idx - 1]
				rep = 3 + _bits(2)
			elif sym == 17:
				rep = 3 + _bits(3)
			else:
				rep = 11 + _bits(7)
			if idx + rep > nlen + ndist:
				error = "too many lengths"
				return []
			for i in rep:
				all[idx] = prev
				idx += 1
	if not error.is_empty():
		return []
	return [_build(all.slice(0, nlen)), _build(all.slice(nlen))]


static func _build_fixed() -> void:
	var l := PackedInt32Array()
	l.resize(288)
	for i in 288:
		l[i] = 8 if i < 144 else (9 if i < 256 else (7 if i < 280 else 8))
	_fixed_lit = _build(l)
	var d := PackedInt32Array()
	d.resize(30)
	d.fill(5)
	_fixed_dist = _build(d)
