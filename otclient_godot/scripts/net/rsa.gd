class_name Rsa
extends RefCounted
## Textbook RSA public-key encryption (no padding) as used by the Tibia login
## block. Big integers are little-endian arrays of 16-bit limbs and the modular
## exponentiation uses Montgomery multiplication, so no big division is needed.

const LIMB_BITS := 16
const LIMB_MASK := 0xFFFF

## Public modulus used by OpenTibia servers (TFS, Canary, ...).
const OTSERV_N := "109120132967399429278860960508995541528237502902798129123468757937266291492576446330739696001110603907230888610072655818825358503429057592827629436413108566029093628212635953836686562675849720620786279431090218017681061521755056710823876476444260558147179707119674283982419152118103759076030616683978566631413"
const DEFAULT_E := 65537

var _n: PackedInt64Array
var _e: int
var _limbs: int
var _n_prime: int
var _r2: PackedInt64Array
var byte_size: int


func _init(modulus_decimal: String = OTSERV_N, exponent: int = DEFAULT_E) -> void:
	_n = from_decimal(modulus_decimal)
	_e = exponent
	_limbs = _n.size()
	var bits := (_limbs - 1) * LIMB_BITS + _bit_length(_n[_limbs - 1])
	byte_size = (bits + 7) / 8
	_n_prime = _compute_n_prime(_n[0])
	_r2 = _compute_r2()


## Encrypts the last `byte_size` bytes of `block` (big-endian) in place.
func encrypt_block(block: PackedByteArray, offset: int) -> void:
	var m := from_bytes_be(block.slice(offset, offset + byte_size), _limbs)
	var c := mod_pow(m)
	var out := to_bytes_be(c, byte_size)
	for i in byte_size:
		block[offset + i] = out[i]


func mod_pow(m: PackedInt64Array) -> PackedInt64Array:
	var one := PackedInt64Array()
	one.resize(_limbs)
	one[0] = 1
	var base := _mont_mul(m, _r2)          # m * R mod n
	var result := _mont_mul(one, _r2)      # 1 * R mod n
	var e := _e
	var bits: Array[int] = []
	while e > 0:
		bits.push_front(e & 1)
		e >>= 1
	for b in bits:
		result = _mont_mul(result, result)
		if b == 1:
			result = _mont_mul(result, base)
	return _mont_mul(result, one)          # leave Montgomery form


# --- Montgomery arithmetic (CIOS) ------------------------------------------

func _mont_mul(a: PackedInt64Array, b: PackedInt64Array) -> PackedInt64Array:
	var s := _limbs
	var t := PackedInt64Array()
	t.resize(s + 2)
	var n := _n
	for i in s:
		var bi := b[i]
		var c := 0
		for j in s:
			var v := t[j] + a[j] * bi + c
			t[j] = v & LIMB_MASK
			c = v >> LIMB_BITS
		var v2 := t[s] + c
		t[s] = v2 & LIMB_MASK
		t[s + 1] = v2 >> LIMB_BITS
		var m := (t[0] * _n_prime) & LIMB_MASK
		c = (t[0] + m * n[0]) >> LIMB_BITS
		for j in range(1, s):
			var v := t[j] + m * n[j] + c
			t[j - 1] = v & LIMB_MASK
			c = v >> LIMB_BITS
		v2 = t[s] + c
		t[s - 1] = v2 & LIMB_MASK
		t[s] = t[s + 1] + (v2 >> LIMB_BITS)
		t[s + 1] = 0
	var res := t.slice(0, s + 1)
	if _cmp(res, n) >= 0:
		_sub_in_place(res, n)
	res.resize(s)
	return res


func _compute_n_prime(n0: int) -> int:
	# Newton iteration for n0^-1 mod 2^16, then negate.
	var x := n0
	for i in 5:
		x = (x * (2 - n0 * x)) & LIMB_MASK
	return (-x) & LIMB_MASK


func _compute_r2() -> PackedInt64Array:
	# R = 2^(16*limbs); R^2 mod n computed by doubling 1 a total of 2*16*limbs times.
	var r := PackedInt64Array()
	r.resize(_limbs + 1)
	r[0] = 1
	for i in 2 * LIMB_BITS * _limbs:
		var carry := 0
		for j in _limbs + 1:
			var v := (r[j] << 1) | carry
			r[j] = v & LIMB_MASK
			carry = v >> LIMB_BITS
		if _cmp(r, _n) >= 0:
			_sub_in_place(r, _n)
	r.resize(_limbs)
	return r


# --- helpers ---------------------------------------------------------------

## Compares a (any length) with b (any length).
static func _cmp(a: PackedInt64Array, b: PackedInt64Array) -> int:
	var n := maxi(a.size(), b.size())
	for i in range(n - 1, -1, -1):
		var x := a[i] if i < a.size() else 0
		var y := b[i] if i < b.size() else 0
		if x != y:
			return 1 if x > y else -1
	return 0


## a -= b, assuming a >= b and a.size() >= b.size().
static func _sub_in_place(a: PackedInt64Array, b: PackedInt64Array) -> void:
	var borrow := 0
	for i in a.size():
		var v := a[i] - (b[i] if i < b.size() else 0) - borrow
		if v < 0:
			v += 1 << LIMB_BITS
			borrow = 1
		else:
			borrow = 0
		a[i] = v


static func _bit_length(v: int) -> int:
	var n := 0
	while v > 0:
		n += 1
		v >>= 1
	return n


static func from_decimal(s: String) -> PackedInt64Array:
	var limbs := PackedInt64Array([0])
	for ch in s.strip_edges():
		var d := ch.unicode_at(0) - 48
		if d < 0 or d > 9:
			continue
		var carry := d
		for i in limbs.size():
			var v := limbs[i] * 10 + carry
			limbs[i] = v & LIMB_MASK
			carry = v >> LIMB_BITS
		while carry > 0:
			limbs.append(carry & LIMB_MASK)
			carry >>= LIMB_BITS
	return limbs


static func from_bytes_be(bytes: PackedByteArray, limbs: int) -> PackedInt64Array:
	var out := PackedInt64Array()
	out.resize(limbs)
	var n := bytes.size()
	for i in n:
		var bit_pos := (n - 1 - i) * 8
		var li := bit_pos / LIMB_BITS
		if li < limbs:
			out[li] |= bytes[i] << (bit_pos % LIMB_BITS)
	return out


static func to_bytes_be(v: PackedInt64Array, size: int) -> PackedByteArray:
	var out := PackedByteArray()
	out.resize(size)
	for i in size:
		var bit_pos := (size - 1 - i) * 8
		var li := bit_pos / LIMB_BITS
		out[i] = (v[li] >> (bit_pos % LIMB_BITS)) & 0xFF if li < v.size() else 0
	return out


static func to_decimal(v: PackedInt64Array) -> String:
	var work := v.duplicate()
	var digits := ""
	while true:
		var all_zero := true
		for x in work:
			if x != 0:
				all_zero = false
				break
		if all_zero:
			break
		var rem := 0
		for i in range(work.size() - 1, -1, -1):
			var cur := (rem << LIMB_BITS) | work[i]
			work[i] = cur / 10
			rem = cur % 10
		digits = str(rem) + digits
	return "0" if digits.is_empty() else digits
