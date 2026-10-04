#!/usr/bin/env python3
"""Converts the LZMA sprite sheets of a Tibia 12.x-15.x client to PNG.

The Godot client can decode the sheets itself, but its GDScript LZMA decoder
takes about a second per sheet. Running this once makes loading instant:

    python3 tools/convert_sprites.py /path/to/Tibia/assets

For every "sprite" entry in catalog-content.json it writes <file>.png next to
the original <file> (e.g. sprites-1234.bmp.lzma.png). Only the Python
standard library is used.
"""
import argparse
import json
import lzma
import os
import struct
import sys
import zlib

CIP_MAGIC = bytes([0x70, 0x0A, 0xFA, 0x80, 0x24])


def decode_cip_lzma(raw):
    """Returns the BMP bytes stored in a CipSoft .bmp.lzma file."""
    p = 0
    while raw[p] == 0:
        p += 1
    if raw[p:p + 5] != CIP_MAGIC:
        raise ValueError("missing CipSoft header magic")
    p += 5
    while raw[p] & 0x80:
        p += 1
    p += 1
    props = raw[p]
    lc, rem = props % 9, props // 9
    lp, pb = rem % 5, rem // 5
    dict_size = struct.unpack_from("<I", raw, p + 1)[0]
    p += 13  # props byte, u32 dictionary size, u64 compressed size
    filters = [{"id": lzma.FILTER_LZMA1, "lc": lc, "lp": lp, "pb": pb, "dict_size": dict_size}]
    dec = lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=filters)
    return dec.decompress(raw[p:])


def encode_cip_lzma(bmp, lc=3, lp=0, pb=2, dict_size=1 << 20):
    """Inverse of decode_cip_lzma (used to build test assets)."""
    filters = [{"id": lzma.FILTER_LZMA1, "lc": lc, "lp": lp, "pb": pb, "dict_size": dict_size}]
    stream = lzma.compress(bmp, format=lzma.FORMAT_RAW, filters=filters)
    lzma_file = bytes([(pb * 5 + lp) * 9 + lc]) + struct.pack("<IQ", dict_size, len(stream)) + stream
    size = len(lzma_file)
    varint = bytearray()
    while True:
        b = size & 0x7F
        size >>= 7
        if size:
            varint.append(b | 0x80)
        else:
            varint.append(b)
            break
    header = bytes(32 - 5 - len(varint)) + CIP_MAGIC + bytes(varint)
    return header + lzma_file


def bmp_to_rgba(bmp):
    """32-bit BGRA bitmap -> (width, height, RGBA rows top-down), magenta -> transparent."""
    offset = struct.unpack_from("<I", bmp, 10)[0]
    width, height = struct.unpack_from("<ii", bmp, 18)
    bottom_up = height > 0
    height = abs(height)
    stride = width * 4
    rows = []
    for y in range(height):
        src_y = height - 1 - y if bottom_up else y
        row = bytearray(bmp[offset + src_y * stride: offset + (src_y + 1) * stride])
        # BGRA -> RGBA
        row[0::4], row[2::4] = row[2::4], row[0::4]
        for x in range(0, stride, 4):
            if row[x] == 0xFF and row[x + 1] == 0 and row[x + 2] == 0xFF:
                row[x:x + 4] = b"\0\0\0\0"
        rows.append(bytes(row))
    return width, height, rows


def rgba_to_bmp(width, height, rgba_rows):
    """Top-down RGBA rows -> 32-bit bottom-up BGRA bitmap (CipSoft layout)."""
    pixels = bytearray()
    for row in reversed(rgba_rows):
        r = bytearray(row)
        r[0::4], r[2::4] = r[2::4], r[0::4]
        pixels += r
    header = struct.pack("<2sIHHI", b"BM", 54 + len(pixels), 0, 0, 54)
    info = struct.pack("<IiiHHIIiiII", 40, width, height, 1, 32, 0, len(pixels), 2835, 2835, 0, 0)
    return header + info + bytes(pixels)


def write_png(path, width, height, rows):
    raw = b"".join(b"\0" + r for r in rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 6)))
        f.write(chunk(b"IEND", b""))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("assets", help="folder containing catalog-content.json")
    ap.add_argument("--force", action="store_true", help="overwrite existing PNG files")
    args = ap.parse_args()

    with open(os.path.join(args.assets, "catalog-content.json")) as f:
        catalog = json.load(f)
    sheets = [e for e in catalog if e.get("type") == "sprite"]
    for i, entry in enumerate(sheets, 1):
        src = os.path.join(args.assets, entry["file"])
        dst = src + ".png"
        if os.path.exists(dst) and not args.force:
            continue
        with open(src, "rb") as f:
            bmp = decode_cip_lzma(f.read())
        write_png(dst, *bmp_to_rgba(bmp))
        if i % 100 == 0 or i == len(sheets):
            print(f"{i}/{len(sheets)} sheets converted", file=sys.stderr)


if __name__ == "__main__":
    main()
