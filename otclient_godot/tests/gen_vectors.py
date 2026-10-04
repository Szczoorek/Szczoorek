#!/usr/bin/env python3
"""Writes tests/vectors.json: reference results computed with Python's own
zlib, lzma and big integers, checked by tests/run_tests.gd."""
import json, lzma, os, random, struct, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
N = int("109120132967399429278860960508995541528237502902798129123468757937266291492576446330739696001110603907230888610072655818825358503429057592827629436413108566029093628212635953836686562675849720620786279431090218017681061521755056710823876476444260558147179707119674283982419152118103759076030616683978566631413")


def xtea_encrypt(data, key):
    out = b""
    for j in range(0, len(data), 8):
        v0, v1 = struct.unpack("<II", data[j:j + 8])
        s = 0
        for _ in range(32):
            v0 = (v0 + ((((v1 << 4) ^ (v1 >> 5)) + v1) ^ (s + key[s & 3]))) & 0xFFFFFFFF
            s = (s + 0x9E3779B9) & 0xFFFFFFFF
            v1 = (v1 + ((((v0 << 4) ^ (v0 >> 5)) + v0) ^ (s + key[(s >> 11) & 3]))) & 0xFFFFFFFF
        out += struct.pack("<II", v0, v1)
    return out


def raw_deflate(data, level, flush=zlib.Z_FINISH):
    co = zlib.compressobj(level, zlib.DEFLATED, -15)
    return co.compress(data) + co.flush(flush)


def main():
    rnd = random.Random(1234)
    key = [0x01234567, 0x89ABCDEF, 0xDEADBEEF, 0x0BADF00D]
    pt = bytes(range(64))
    rsa_in = bytes([0]) + bytes(rnd.randrange(256) for _ in range(127))
    rsa_out = pow(int.from_bytes(rsa_in, "big"), 65537, N).to_bytes(128, "big")

    words = [b"tile", b"ground", b"creature", b"rat", b"Thais", b"\x00\x01", b"\xff\xff"]
    text = b"".join(rnd.choice(words) + bytes([rnd.randrange(256)]) for _ in range(4000))
    lz_props = {"id": lzma.FILTER_LZMA1, "lc": 3, "lp": 0, "pb": 2, "dict_size": 1 << 16}
    lz = lzma.compress(text, format=lzma.FORMAT_RAW, filters=[lz_props])

    vectors = {
        "xtea_key": key,
        "xtea_plain": pt.hex(),
        "xtea_cipher": xtea_encrypt(pt, key).hex(),
        "rsa_in": rsa_in.hex(),
        "rsa_out": rsa_out.hex(),
        "plain": text.hex(),
        "deflate_fixed": raw_deflate(text[:200], 1).hex(),
        "deflate_dynamic": raw_deflate(text, 9).hex(),
        "deflate_stored": raw_deflate(text[:500], 0).hex(),
        "deflate_sync": raw_deflate(text, 6, zlib.Z_SYNC_FLUSH).hex(),
        "lzma_raw": lz.hex(),
        "lzma_props": [3, 0, 2, 1 << 16],
    }
    with open(os.path.join(HERE, "vectors.json"), "w") as f:
        json.dump(vectors, f)


if __name__ == "__main__":
    main()
