class_name Xtea
extends RefCounted
## XTEA (32 rounds, little-endian words) as used by the Tibia protocol.

const DELTA := 0x9E3779B9
const MASK := 0xFFFFFFFF


static func generate_key() -> PackedInt64Array:
	var key := PackedInt64Array()
	for i in 4:
		key.append(randi() & MASK)
	return key


## Encrypts `data` in place. Its size must be a multiple of 8.
static func encrypt(data: PackedByteArray, key: PackedInt64Array) -> void:
	assert(data.size() % 8 == 0)
	var k0 := key[0]
	var k1 := key[1]
	var k2 := key[2]
	var k3 := key[3]
	var ks := [k0, k1, k2, k3]
	var n := data.size()
	var j := 0
	while j < n:
		var v0 := data.decode_u32(j)
		var v1 := data.decode_u32(j + 4)
		var s := 0
		for i in 32:
			v0 = (v0 + (((((v1 << 4) & MASK) ^ (v1 >> 5)) + v1) ^ (s + ks[s & 3]))) & MASK
			s = (s + DELTA) & MASK
			v1 = (v1 + (((((v0 << 4) & MASK) ^ (v0 >> 5)) + v0) ^ (s + ks[(s >> 11) & 3]))) & MASK
		data.encode_u32(j, v0)
		data.encode_u32(j + 4, v1)
		j += 8


## Decrypts `data` in place. Returns false when the size is not a multiple of 8.
static func decrypt(data: PackedByteArray, key: PackedInt64Array, from: int = 0) -> bool:
	if (data.size() - from) % 8 != 0:
		return false
	var ks := [key[0], key[1], key[2], key[3]]
	var n := data.size()
	var j := from
	while j < n:
		var v0 := data.decode_u32(j)
		var v1 := data.decode_u32(j + 4)
		var s := (DELTA * 32) & MASK
		for i in 32:
			v1 = (v1 - (((((v0 << 4) & MASK) ^ (v0 >> 5)) + v0) ^ (s + ks[(s >> 11) & 3]))) & MASK
			s = (s - DELTA) & MASK
			v0 = (v0 - (((((v1 << 4) & MASK) ^ (v1 >> 5)) + v1) ^ (s + ks[s & 3]))) & MASK
		data.encode_u32(j, v0)
		data.encode_u32(j + 4, v1)
		j += 8
	return true
