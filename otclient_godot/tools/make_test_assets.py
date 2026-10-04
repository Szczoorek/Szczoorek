#!/usr/bin/env python3
"""Builds a tiny synthetic Tibia 15.x asset set (catalog-content.json,
appearances.dat, CipSoft LZMA sprite sheets) for tests and the mock server.
Real game assets are copyrighted and must come from your own client install.

    python3 tools/make_test_assets.py tests/fixture_assets
"""
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from convert_sprites import encode_cip_lzma, rgba_to_bmp  # noqa: E402

SHEET = 384

# Appearance ids used by tools/mock_server.py
ITEM_GRASS, ITEM_STONE, ITEM_WALL, ITEM_TREE, ITEM_COIN, ITEM_TORCH, ITEM_BACKPACK, ITEM_BORDER = 100, 101, 102, 103, 104, 105, 106, 107
OUTFIT_HUMAN = 128
EFFECT_SPARKLE = 1
MISSILE_ARROW = 1


# --- protobuf encoding -------------------------------------------------------

def varint(v):
    out = bytearray()
    v &= (1 << 64) - 1
    while True:
        b = v & 0x7F
        v >>= 7
        if v:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def f_varint(field, v):
    return varint(field << 3) + varint(v)


def f_bytes(field, data):
    return varint((field << 3) | 2) + varint(len(data)) + data


def f_packed(field, values):
    return f_bytes(field, b"".join(varint(v) for v in values))


def sprite_info(sprite_ids, px=1, py=1, pz=1, layers=1, phases=None):
    msg = f_varint(1, px) + f_varint(2, py) + f_varint(3, pz) + f_varint(4, layers) + f_packed(5, sprite_ids)
    if phases:
        anim = f_varint(1, 0) + f_varint(4, 0)
        for d in phases:
            anim += f_bytes(6, f_varint(1, d) + f_varint(2, d))
        msg += f_bytes(6, anim)
    return msg


def frame_group(group_type, info):
    return f_varint(1, group_type) + f_varint(2, 0) + f_bytes(3, info)


def appearance(aid, groups, flags=b"", name=""):
    msg = f_varint(1, aid)
    for g in groups:
        msg += f_bytes(2, g)
    if flags:
        msg += f_bytes(3, flags)
    if name:
        msg += f_bytes(4, name.encode())
    return msg


# --- pixel art ----------------------------------------------------------------

class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = bytearray(w * h * 4)

    def put(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            i = (y * self.w + x) * 4
            self.px[i:i + 4] = bytes(c if len(c) == 4 else (*c, 255))

    def rect(self, x0, y0, w, h, c):
        for y in range(y0, y0 + h):
            for x in range(x0, x0 + w):
                self.put(x, y, c)

    def disc(self, cx, cy, r, c):
        for y in range(cy - r, cy + r + 1):
            for x in range(cx - r, cx + r + 1):
                if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                    self.put(x, y, c)

    def blit(self, other, ox, oy):
        for y in range(other.h):
            row = other.px[y * other.w * 4:(y + 1) * other.w * 4]
            i = ((oy + y) * self.w + ox) * 4
            self.px[i:i + len(row)] = row

    def rows(self):
        return [bytes(self.px[y * self.w * 4:(y + 1) * self.w * 4]) for y in range(self.h)]


def tile(seed, base, spots):
    c = Canvas(32, 32)
    c.rect(0, 0, 32, 32, base)
    s = seed
    for _ in range(40):
        s = (s * 1103515245 + 12345) & 0x7FFFFFFF
        c.put(s % 32, (s >> 8) % 32, spots)
    return c


def figure(direction, step, template):
    """32x32 humanoid; template=True draws the colour mask layer."""
    c = Canvas(32, 32)
    head = (255, 255, 0) if template else (230, 190, 150)
    body = (255, 0, 0) if template else (200, 200, 200)
    legs = (0, 255, 0) if template else (200, 200, 200)
    feet = (0, 0, 255) if template else (200, 200, 200)
    sway = (-2, 2)[step % 2] if step else 0
    c.rect(12, 14, 8, 9, body)
    c.rect(12 + (sway if sway < 0 else 0), 23, 3, 6, legs)
    c.rect(17 + (sway if sway > 0 else 0), 23, 3, 6, legs)
    c.rect(11 + (sway if sway < 0 else 0), 29, 4, 2, feet)
    c.rect(17 + (sway if sway > 0 else 0), 29, 4, 2, feet)
    c.disc(16, 9, 5, head)
    if not template:
        # facing marker: N, E, S, W
        eye = [(16, 5), (20, 9), (16, 12), (12, 9)][direction]
        c.rect(eye[0] - 1, eye[1] - 1, 2, 2, (20, 20, 20))
    return c


def build(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    # Keep the Godot editor from importing these files when they live inside the project.
    open(os.path.join(out_dir, ".gdignore"), "w").close()
    small = []   # 32x32 sprites, ids from 1
    big = []     # 64x64 sprites

    def add(c):
        small.append(c)
        return len(small)

    grass = add(tile(1, (60, 140, 50), (40, 110, 30)))
    stone = add(tile(2, (130, 130, 130), (100, 100, 100)))
    wall = Canvas(32, 32)
    wall.rect(0, 0, 32, 32, (120, 80, 50))
    for y in range(0, 32, 8):
        wall.rect(0, y, 32, 1, (70, 45, 30))
    wall_id = add(wall)
    coin = Canvas(32, 32)
    coin.disc(20, 22, 5, (240, 200, 40))
    coin_id = add(coin)
    torch_ids = []
    for flame in ((255, 160, 0), (255, 220, 60)):
        t = Canvas(32, 32)
        t.rect(18, 16, 3, 12, (90, 60, 30))
        t.disc(19, 13, 3, flame)
        torch_ids.append(add(t))
    bag = Canvas(32, 32)
    bag.rect(14, 16, 12, 12, (150, 100, 50))
    bag_id = add(bag)
    border = Canvas(32, 32)
    border.rect(0, 0, 32, 4, (90, 70, 40))
    border_id = add(border)
    effect_ids = []
    for r in (3, 6, 9):
        e = Canvas(32, 32)
        e.disc(16, 16, r, (120, 200, 255, 200))
        effect_ids.append(add(e))
    missile_ids = []
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            m = Canvas(32, 32)
            for i in range(-6, 7):
                m.put(16 + i * dx, 16 + i * dy, (250, 250, 250))
            m.disc(16 + 6 * dx, 16 + 6 * dy, 2, (255, 80, 80))
            missile_ids.append(add(m))
    # outfit: groups idle (1 phase) and moving (2 phases); 4 directions, 2 layers
    outfit_groups = []
    for phases in ((0,), (1, 2)):
        ids = []
        for step in phases:
            for d in range(4):
                ids.append(add(figure(d, step, False)))
                ids.append(add(figure(d, step, True)))
        outfit_groups.append(ids)
    tree = Canvas(64, 64)
    tree.rect(42, 40, 8, 22, (100, 70, 40))
    tree.disc(44, 28, 18, (30, 110, 40))
    big.append(tree)
    tree_id = 145  # first id of the 64x64 sheet

    # sheets
    def sheet(sprites, size, cols):
        c = Canvas(SHEET, SHEET)
        for i, s in enumerate(sprites):
            c.blit(s, (i % cols) * size, (i // cols) * size)
        return c

    files = []
    for name, sprites, size, layout, first in (("sprites-0.bmp.lzma", small, 32, 0, 1),
                                                ("sprites-1.bmp.lzma", big, 64, 3, 145)):
        cols = SHEET // size
        canvas = sheet(sprites, size, cols)
        data = encode_cip_lzma(rgba_to_bmp(SHEET, SHEET, canvas.rows()))
        with open(os.path.join(out_dir, name), "wb") as f:
            f.write(data)
        files.append({"type": "sprite", "file": name, "spritetype": layout,
                      "firstspriteid": first, "lastspriteid": first + len(sprites) - 1, "area": 64})

    # appearances
    objects = [
        appearance(ITEM_GRASS, [frame_group(2, sprite_info([grass]))], f_bytes(1, f_varint(1, 150)) + f_bytes(30, f_varint(1, 24)), "grass"),
        appearance(ITEM_STONE, [frame_group(2, sprite_info([stone]))], f_bytes(1, f_varint(1, 100)), "stone floor"),
        appearance(ITEM_WALL, [frame_group(2, sprite_info([wall_id]))], f_varint(3, 1) + f_varint(13, 1) + f_varint(14, 1) + f_varint(15, 1), "wall"),
        appearance(ITEM_TREE, [frame_group(2, sprite_info([tree_id]))], f_varint(13, 1) + f_varint(14, 1) + f_varint(15, 1) + f_bytes(26, f_varint(1, 8) + f_varint(2, 8)), "tree"),
        appearance(ITEM_COIN, [frame_group(2, sprite_info([coin_id]))], f_varint(6, 1) + f_varint(18, 1), "gold coin"),
        appearance(ITEM_TORCH, [frame_group(2, sprite_info(torch_ids, phases=[300, 300]))], f_bytes(23, f_varint(1, 6) + f_varint(2, 206)) + f_varint(29, 1), "torch"),
        appearance(ITEM_BACKPACK, [frame_group(2, sprite_info([bag_id]))], f_varint(5, 1) + f_varint(18, 1), "backpack"),
        appearance(ITEM_BORDER, [frame_group(2, sprite_info([border_id]))], f_varint(2, 1), "border"),
    ]
    outfits = [appearance(OUTFIT_HUMAN, [
        frame_group(0, sprite_info(outfit_groups[0], px=4, layers=2)),
        frame_group(1, sprite_info(outfit_groups[1], px=4, layers=2, phases=[150, 150])),
    ], name="human")]
    effects = [appearance(EFFECT_SPARKLE, [frame_group(2, sprite_info(effect_ids, phases=[100, 100, 100]))])]
    missiles = [appearance(MISSILE_ARROW, [frame_group(2, sprite_info(missile_ids, px=3, py=3))])]
    blob = b"".join(f_bytes(1, o) for o in objects) + b"".join(f_bytes(2, o) for o in outfits)
    blob += b"".join(f_bytes(3, o) for o in effects) + b"".join(f_bytes(4, o) for o in missiles)
    with open(os.path.join(out_dir, "appearances-test.dat"), "wb") as f:
        f.write(blob)
    files.insert(0, {"type": "appearances", "file": "appearances-test.dat"})
    with open(os.path.join(out_dir, "catalog-content.json"), "w") as f:
        json.dump(files, f, indent=1)
    with open(os.path.join(out_dir, "assets.json.sha256"), "w") as f:
        f.write("synthetic-test-assets")
    print(f"wrote {len(small) + len(big)} sprites to {out_dir}")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "tests/fixture_assets")
