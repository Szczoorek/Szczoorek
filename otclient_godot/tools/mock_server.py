#!/usr/bin/env python3
"""Minimal Tibia 15.25 server for testing the Godot client without a real
OpenTibia server. It speaks the same wire format as Canary for client 15.25:
HTTP login service, world-name prelude, login challenge, RSA + XTEA, sequenced
and deflate-compressed packets, and enough game packets to walk around a small
map, chat and see effects.

    python3 tools/make_test_assets.py tests/fixture_assets
    python3 tools/mock_server.py            # HTTP :8080, game :7172

Log in with any account/password, URL http://127.0.0.1:8080/login.php and the
assets folder tests/fixture_assets.

Chat commands: "fire" (missile + effect), "dark" / "light" (world light),
"rat" (spawns a monster), "exiva" (server text message).
"""
import argparse
import json
import os
import random
import socket
import struct
import sys
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_test_assets import (EFFECT_SPARKLE, ITEM_BACKPACK, ITEM_BORDER, ITEM_COIN, ITEM_GRASS,  # noqa: E402
                              ITEM_STONE, ITEM_TORCH, ITEM_TREE, ITEM_WALL, MISSILE_ARROW, OUTFIT_HUMAN)

# Public OpenTibia RSA key (the matching modulus is built into every OT client).
RSA_P = 14299623962416399520070177382898895550795403345466153217470516082934737582776038882967213386204600674145392845853859217990626450972452084065728686565928113
RSA_Q = 7630979195970404721891201847792002125535401292779123937207447574596692788513647179235335529307251350570728407373705564708871762033017096809910315212884101
RSA_N = RSA_P * RSA_Q
RSA_D = pow(65537, -1, (RSA_P - 1) * (RSA_Q - 1))

WORLD = "Mock"
RANGE_L, RANGE_T, RANGE_R, RANGE_B = 8, 6, 9, 7
START = (100, 100, 7)
STACKABLE = {ITEM_COIN}
CONTAINERS = {ITEM_BACKPACK}
UNPASSABLE = {ITEM_WALL, ITEM_TREE}

verbose = False


def log(*a):
    if verbose:
        print("[mock]", *a, flush=True)


# --- crypto / framing ----------------------------------------------------------

def xtea_encrypt(data, k):
    out = bytearray()
    for j in range(0, len(data), 8):
        v0, v1 = struct.unpack_from("<II", data, j)
        s = 0
        for _ in range(32):
            v0 = (v0 + ((((v1 << 4) ^ (v1 >> 5)) + v1) ^ (s + k[s & 3]))) & 0xFFFFFFFF
            s = (s + 0x9E3779B9) & 0xFFFFFFFF
            v1 = (v1 + ((((v0 << 4) ^ (v0 >> 5)) + v0) ^ (s + k[(s >> 11) & 3]))) & 0xFFFFFFFF
        out += struct.pack("<II", v0, v1)
    return bytes(out)


def xtea_decrypt(data, k):
    out = bytearray()
    for j in range(0, len(data), 8):
        v0, v1 = struct.unpack_from("<II", data, j)
        s = (0x9E3779B9 * 32) & 0xFFFFFFFF
        for _ in range(32):
            v1 = (v1 - ((((v0 << 4) ^ (v0 >> 5)) + v0) ^ (s + k[(s >> 11) & 3]))) & 0xFFFFFFFF
            s = (s - 0x9E3779B9) & 0xFFFFFFFF
            v0 = (v0 - ((((v1 << 4) ^ (v1 >> 5)) + v1) ^ (s + k[s & 3]))) & 0xFFFFFFFF
        out += struct.pack("<II", v0, v1)
    return bytes(out)


class Writer:
    def __init__(self):
        self.b = bytearray()

    def u8(self, v):
        self.b += struct.pack("<B", v & 0xFF); return self

    def u16(self, v):
        self.b += struct.pack("<H", v & 0xFFFF); return self

    def u32(self, v):
        self.b += struct.pack("<I", v & 0xFFFFFFFF); return self

    def u64(self, v):
        self.b += struct.pack("<Q", v); return self

    def string(self, s):
        data = s.encode("latin-1", "replace")
        self.u16(len(data)); self.b += data; return self

    def pos(self, p):
        return self.u16(p[0]).u16(p[1]).u8(p[2])

    def double(self, v, precision=3):
        return self.u8(precision).u32(int(round(v * 10 ** precision)) + 0x7FFFFFFF)


class Reader:
    def __init__(self, b):
        self.b, self.p = b, 0

    def u8(self):
        v = self.b[self.p]; self.p += 1; return v

    def u16(self):
        v = struct.unpack_from("<H", self.b, self.p)[0]; self.p += 2; return v

    def u32(self):
        v = struct.unpack_from("<I", self.b, self.p)[0]; self.p += 4; return v

    def string(self):
        n = self.u16(); s = self.b[self.p:self.p + n].decode("latin-1"); self.p += n; return s

    def pos(self):
        return (self.u16(), self.u16(), self.u8())


# --- world ------------------------------------------------------------------------

class World:
    def __init__(self):
        self.items = {}   # (x, y, z) -> [item ids]
        for x in range(60, 141):
            for y in range(60, 141):
                self.items[(x, y, 7)] = [ITEM_GRASS]
        for x in range(95, 106):
            self.items[(x, 100, 7)] = [ITEM_STONE]
        for i in range(94, 107):
            for p in ((i, 94), (i, 106), (94, i), (106, i)):
                if p not in ((100, 94), (100, 106), (94, 100), (106, 100)):
                    self.items[(p[0], p[1], 7)] = [ITEM_GRASS, ITEM_WALL]
        for p in ((97, 97), (110, 96), (90, 104), (112, 108), (88, 90)):
            self.items[(p[0], p[1], 7)] = [ITEM_GRASS, ITEM_TREE]
        self.items[(102, 97, 7)] = [ITEM_STONE, ITEM_TORCH]
        self.items[(98, 102, 7)] = [ITEM_GRASS, ITEM_BORDER, ITEM_COIN]
        self.items[(103, 103, 7)] = [ITEM_GRASS, ITEM_BACKPACK]
        self.creatures = {}  # id -> dict
        self.next_id = 0x40000001

    def add_creature(self, name, pos, kind, outfit, speed=200):
        cid = self.next_id
        self.next_id += 1
        self.creatures[cid] = {"id": cid, "name": name, "pos": pos, "kind": kind, "outfit": outfit,
                               "dir": 2, "speed": speed, "health": 100}
        return cid

    def creatures_at(self, pos):
        return [c for c in self.creatures.values() if c["pos"] == pos]

    def walkable(self, pos):
        ids = self.items.get(pos)
        if not ids or any(i in UNPASSABLE for i in ids):
            return False
        return not self.creatures_at(pos)


# --- game session -------------------------------------------------------------------

class Session:
    def __init__(self, sock, world):
        self.sock = sock
        self.world = world
        self.key = None
        self.seq = 0
        self.client_seq = 0
        self.known = set()
        self.player = None
        self.lock = threading.Lock()
        self.alive = True
        self.light = (250, 215)
        self.spawned = []

    # framing
    def recv_exact(self, n):
        buf = b""
        while len(buf) < n:
            chunk = self.sock.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("client closed")
            buf += chunk
        return buf

    def recv_frame(self):
        blocks = struct.unpack("<H", self.recv_exact(2))[0]
        frame = self.recv_exact(blocks * 8 + 4)
        seq = struct.unpack_from("<I", frame)[0]
        body = frame[4:]
        if self.key:
            body = xtea_decrypt(body, self.key)
            if seq != self.client_seq:
                raise ValueError(f"bad client sequence {seq}, expected {self.client_seq}")
        self.client_seq += 1
        pad = body[0]
        return body[1:len(body) - pad]

    def send(self, payload, raw_checksum=None):
        with self.lock:
            flags = 0
            if self.key and len(payload) >= 128:
                co = zlib.compressobj(6, zlib.DEFLATED, -15)
                payload = co.compress(payload) + co.flush()
                flags = 1 << 31
            pad = 8 - (len(payload) % 8) - 1
            inner = bytes([pad]) + payload + b"\x33" * pad
            if self.key:
                inner = xtea_encrypt(inner, self.key)
                self.seq += 1
                header = struct.pack("<I", flags | self.seq)
            else:
                header = struct.pack("<I", raw_checksum if raw_checksum is not None else 0)
            frame = header + inner
            self.sock.sendall(struct.pack("<H", (len(frame) - 4) // 8) + frame)

    # encoding helpers
    def write_creature(self, w, c):
        if c["id"] in self.known:
            w.u16(0x62).u32(c["id"])
        else:
            self.known.add(c["id"])
            w.u16(0x61).u32(0).u32(c["id"]).u8(c["kind"]).string(c["name"])
        w.u8(c["health"]).u8(c["dir"])
        o = c["outfit"]
        w.u16(o[0]).u8(o[1]).u8(o[2]).u8(o[3]).u8(o[4]).u8(0)
        w.u16(0)  # mount
        w.u8(4 if c["kind"] == 0 else 0).u8(215)  # light
        w.u16(c["speed"])
        w.u8(0)  # icons
        w.u8(0).u8(0)  # skull, shield
        return w

    def write_creature_tail(self, w, c, known):
        if not known:
            w.u8(0)  # emblem
        w.u8(c["kind"])
        if c["kind"] == 0:
            w.u8(1)  # vocation
        w.u8(0)     # icon
        w.u8(0xFF)  # mark
        w.u8(0)     # inspection type
        w.u8(1)     # unpassable

    def add_creature(self, w, c):
        known = c["id"] in self.known
        self.write_creature(w, c)
        self.write_creature_tail(w, c, known)

    def write_item(self, w, item_id, count=1):
        w.u16(item_id)
        if item_id in STACKABLE:
            w.u8(count)
        if item_id in CONTAINERS:
            w.u8(0)  # container type

    def tile(self, w, pos):
        for item_id in self.world.items.get(pos, []):
            self.write_item(w, item_id, 37)
        for c in self.world.creatures_at(pos):
            self.add_creature(w, c)

    def floor_description(self, w, x, y, z, width, height, offset, skip):
        for nx in range(width):
            for ny in range(height):
                pos = (x + nx + offset, y + ny + offset, z)
                if pos in self.world.items or self.world.creatures_at(pos):
                    if skip >= 0:
                        w.u8(skip).u8(0xFF)
                    skip = 0
                    self.tile(w, pos)
                elif skip == 0xFE:
                    w.u8(0xFF).u8(0xFF)
                    skip = -1
                else:
                    skip += 1
        return skip

    def map_description(self, w, x, y, z, width, height):
        if z > 7:
            floors = range(z - 2, min(z + 2, 15) + 1)
        else:
            floors = range(7, -1, -1)
        skip = -1
        for nz in floors:
            skip = self.floor_description(w, x, y, nz, width, height, z - nz, skip)
        if skip >= 0:
            w.u8(skip).u8(0xFF)

    def full_map(self):
        p = self.player["pos"]
        w = Writer().u8(0x64).pos(p)
        self.map_description(w, p[0] - RANGE_L, p[1] - RANGE_T, p[2], RANGE_L + RANGE_R + 1, RANGE_T + RANGE_B + 1)
        return w

    # packets
    def login_success(self):
        w = Writer().u8(0x17).u32(self.player["id"]).u16(50)
        w.double(857.36).double(261.29).double(-4795.01)
        w.u8(0).u8(0).string("http://127.0.0.1/store/").u16(25).u8(0)
        w.u8(0x0A)  # pending state
        self.send(bytes(w.b))

    def enter_world(self):
        p = self.player
        w = Writer().u8(0x0F)
        w.b += self.full_map().b
        w.u8(0x78).u8(3)
        self.write_item(w, ITEM_BACKPACK)
        w.u8(0x79).u8(1)
        w.b += self.stats().b
        w.b += self.skills().b
        w.u8(0x82).u8(self.light[0]).u8(self.light[1])
        w.u8(0x8D).u32(p["id"]).u8(4).u8(215)
        w.u8(0xEF).u8(12).u8(30)  # world time
        w.u8(0xB4).u8(17).string("Welcome to the Godot mock server!")
        self.send(bytes(w.b))

    def stats(self):
        w = Writer().u8(0xA0)
        w.u32(185).u32(185).u32(47000).u64(4200).u16(8).u16(4250)
        w.u16(100).u16(0).u16(0).u16(100)
        w.u32(90).u32(90).u8(100).u16(2520).u16(110).u16(0).u16(720).u16(0).u8(0)
        w.u32(0).u32(0)
        return w

    def skills(self):
        w = Writer().u8(0xA1)
        w.u16(3).u16(3).u16(3).u16(5000)
        for level in (10, 12, 14, 10, 11, 13, 10):
            w.u16(level).u16(level).u16(level).u16(2500)
        w.u8(0)
        w.u32(47000).u32(47000).u16(0).u16(20).u8(0).double(0).u8(0)
        for _ in range(5):
            w.double(0)
        w.u16(10).u16(8).u16(0).double(0).double(0).u16(0)
        w.u8(0)
        for _ in range(3):
            w.double(0)
        return w

    def move_creature(self, c, new_pos):
        old = c["pos"]
        c["pos"] = new_pos
        dx, dy = new_pos[0] - old[0], new_pos[1] - old[1]
        c["dir"] = {(0, -1): 0, (1, 0): 1, (0, 1): 2, (-1, 0): 3}.get((dx, 0) if dx else (0, dy), c["dir"])
        w = Writer().u8(0x6D).u16(0xFFFF).u32(c["id"]).pos(new_pos)
        if c is self.player:
            x, y, z = old
            width, height = RANGE_L + RANGE_R + 1, RANGE_T + RANGE_B + 1
            if dy < 0:
                y -= 1
                w.u8(0x65); self.map_description(w, x - RANGE_L, y - RANGE_T, z, width, 1)
            elif dy > 0:
                y += 1
                w.u8(0x67); self.map_description(w, x - RANGE_L, y + RANGE_B, z, width, 1)
            if dx > 0:
                x += 1
                w.u8(0x66); self.map_description(w, x + RANGE_R, y - RANGE_T, z, 1, height)
            elif dx < 0:
                x -= 1
                w.u8(0x68); self.map_description(w, x - RANGE_L, y - RANGE_T, z, 1, height)
        self.send(bytes(w.b))

    def handle(self, body):
        r = Reader(body)
        op = r.u8()
        walk = {0x65: (0, -1), 0x66: (1, 0), 0x67: (0, 1), 0x68: (-1, 0),
                0x6A: (1, -1), 0x6B: (1, 1), 0x6C: (-1, 1), 0x6D: (-1, -1)}
        p = self.player
        if op in walk:
            d = walk[op]
            np = (p["pos"][0] + d[0], p["pos"][1] + d[1], p["pos"][2])
            if self.world.walkable(np):
                self.move_creature(p, np)
            else:
                self.send(bytes(Writer().u8(0xB5).u8(p["dir"]).b + Writer().u8(0xB4).u8(21).string("Sorry, not possible.").b))
        elif op == 0x64:  # auto walk
            dirs = [r.u8() for _ in range(r.u8())]
            vec = {1: (1, 0), 2: (1, -1), 3: (0, -1), 4: (-1, -1), 5: (-1, 0), 6: (-1, 1), 7: (0, 1), 8: (1, 1)}
            for b in dirs:
                d = vec[b]
                np = (p["pos"][0] + d[0], p["pos"][1] + d[1], p["pos"][2])
                if not self.world.walkable(np):
                    break
                self.move_creature(p, np)
                time.sleep(0.25)
        elif op in (0x6F, 0x70, 0x71, 0x72):
            p["dir"] = op - 0x6F
            self.send(bytes(Writer().u8(0x6B).u16(0xFFFF).u32(p["id"]).u16(0x63).u32(p["id"]).u8(p["dir"]).u8(1).b))
        elif op == 0x96:
            mode = r.u8()
            if mode in (5,):
                r.string()
            elif mode in (7,):
                r.u16()
            text = r.string()
            self.on_say(text)
        elif op == 0x8C:
            pos = r.pos(); item_id = r.u16(); stack = r.u8()
            name = {ITEM_GRASS: "grass", ITEM_STONE: "a stone floor", ITEM_WALL: "a wall", ITEM_TREE: "a tree",
                    ITEM_COIN: "37 gold coins", ITEM_TORCH: "a torch", ITEM_BACKPACK: "a backpack"}.get(item_id, "something")
            if item_id == 0x63:
                cs = self.world.creatures_at(pos)
                name = cs[0]["name"] if cs else "nothing"
            self.send(bytes(Writer().u8(0xB4).u8(22).string(f"You see {name}.").b))
        elif op == 0x82:
            pos = r.pos(); item_id = r.u16()
            if item_id == ITEM_BACKPACK:
                w = Writer().u8(0x6E).u8(0)
                self.write_item(w, ITEM_BACKPACK)
                w.string("backpack").u8(20).u8(0).u8(0).u8(1).u8(0).u16(1).u16(0).u8(1)
                self.write_item(w, ITEM_COIN, 12)
                w.u8(0).u8(0).u8(1).u8(0)
                self.send(bytes(w.b))
        elif op == 0x87:
            self.send(bytes(Writer().u8(0x6F).u8(r.u8()).b))
        elif op == 0x97:
            w = Writer().u8(0xAB).u8(2).u16(5).string("Advertising").u16(7).string("Help")
            self.send(bytes(w.b))
        elif op == 0x98:
            cid = r.u16()
            self.send(bytes(Writer().u8(0xAC).u16(cid).string({5: "Advertising", 7: "Help"}.get(cid, "Channel")).u16(0).u16(0).b))
        elif op == 0xA1:
            cid = r.u32()
            c = self.world.creatures.get(cid)
            if c:
                c["health"] = max(0, c["health"] - 25)
                w = Writer().u8(0x8C).u32(cid).u8(c["health"])
                w.u8(0x83).pos(c["pos"]).u8(3).u16(EFFECT_SPARKLE).u8(0).u8(0)
                w.u8(0xB4).u8(23).pos(c["pos"]).u32(25).u8(180).u32(0).u8(0).string(f"{c['name']} loses 25 hitpoints.")
                self.send(bytes(w.b))
        elif op == 0x1E:
            log("ping back")
        elif op == 0x14:
            self.alive = False
        else:
            log(f"unhandled client opcode 0x{op:02X}")

    def on_say(self, text):
        p = self.player
        w = Writer().u8(0xAA).u32(random.randrange(1, 1 << 31)).string(p["name"]).u8(0).u16(8).u8(1).pos(p["pos"]).string(text)
        cmd = text.lower()
        if cmd == "fire":
            target = (p["pos"][0] + 3, p["pos"][1] - 2, p["pos"][2])
            w.u8(0x83).pos(p["pos"]).u8(4).u16(MISSILE_ARROW).u8(3).u8(0xFE).u8(0).u8(0)
            w.u8(0x83).pos(target).u8(3).u16(EFFECT_SPARKLE).u8(0).u8(0)
        elif cmd == "dark":
            self.light = (40, 215)
            w.u8(0x82).u8(40).u8(215)
        elif cmd == "light":
            self.light = (250, 215)
            w.u8(0x82).u8(250).u8(215)
        elif cmd == "rat":
            pos = (p["pos"][0] + 2, p["pos"][1] + 1, 7)
            cid = self.world.add_creature("Rat", pos, 1, (OUTFIT_HUMAN, 0, 94, 0, 0), 120)
            self.spawned.append(cid)
            w.u8(0x6A).pos(pos).u8(1)
            self.add_creature(w, self.world.creatures[cid])
        elif cmd == "exiva":
            w.u8(0xB4).u8(19).string("The Rat is to the south-east.")
        self.send(bytes(w.b))

    def pinger(self):
        while self.alive:
            time.sleep(5)
            try:
                self.send(bytes([0x1D]))
            except OSError:
                return

    def run(self):
        world_name = b""
        while not world_name.endswith(b"\n"):
            world_name += self.recv_exact(1)
        log("world prelude", world_name)
        ts, rnd = int(time.time()), random.randrange(256)
        challenge = bytes([0x1F]) + struct.pack("<I", ts) + bytes([rnd])
        self.send(challenge, raw_checksum=zlib.adler32(b"\x01" + challenge + b"\x71"))

        body = self.recv_frame()
        r = Reader(body)
        assert r.u8() == 0x0A, "expected login packet"
        os_id, proto, version = r.u16(), r.u16(), r.u32()
        version_str, asset_id, preview = r.string(), r.string(), r.u8()
        block = body[r.p:r.p + 128]
        plain = pow(int.from_bytes(block, "big"), RSA_D, RSA_N).to_bytes(128, "big")
        pr = Reader(plain)
        assert pr.u8() == 0, "RSA block must start with 0"
        self.key = [pr.u32() for _ in range(4)]
        pr.u8()
        session_key, char_name = pr.string(), pr.string()
        c_ts, c_rnd = pr.u32(), pr.u8()
        log(f"login os={os_id} proto={proto} version={version} '{version_str}' assets='{asset_id}' char='{char_name}'")
        if (c_ts, c_rnd) != (ts, rnd):
            self.send(bytes(Writer().u8(0x14).string("Invalid login challenge.").b))
            return
        if version != 1525:
            self.send(bytes(Writer().u8(0x14).string(f"Only client 15.25 is supported, got {version}.").b))
            return
        pid = self.world.add_creature(char_name, START, 0, (OUTFIT_HUMAN, 78, 69, 58, 76), 220)
        self.player = self.world.creatures[pid]
        self.login_success()
        threading.Thread(target=self.pinger, daemon=True).start()
        try:
            while self.alive:
                body = self.recv_frame()
                if body:
                    if body[0] == 0x0F and not hasattr(self, "entered"):
                        self.entered = True
                        self.enter_world()
                    else:
                        self.handle(body)
        finally:
            self.world.creatures.pop(pid, None)
            for cid in self.spawned:
                self.world.creatures.pop(cid, None)


def serve_game(port, world):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", port))
    srv.listen(8)
    print(f"game server on 127.0.0.1:{port}", flush=True)
    while True:
        sock, _ = srv.accept()

        def run(s=sock):
            try:
                Session(s, world).run()
            except (ConnectionError, OSError) as e:
                log("session closed:", e)
            except Exception as e:  # noqa: BLE001
                print("[mock] session error:", repr(e), flush=True)
            finally:
                s.close()
        threading.Thread(target=run, daemon=True).start()


def make_http_handler(game_port):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            if data.get("type") != "login":
                reply = {"errorCode": 2, "errorMessage": "Unsupported request type."}
            elif not data.get("email") or not data.get("password"):
                reply = {"errorCode": 3, "errorMessage": "Account name or password is not correct."}
            else:
                reply = {
                    "session": {"sessionkey": f"{data['email']}\n{data['password']}", "lastlogintime": 0,
                                "ispremium": True, "premiumuntil": int(time.time()) + 86400 * 30, "status": "active"},
                    "playdata": {
                        "worlds": [{"id": 0, "name": WORLD, "externaladdressprotected": "127.0.0.1",
                                    "externalportprotected": game_port, "previewstate": 0, "pvptype": 0}],
                        "characters": [{"worldid": 0, "name": "Godot Tester", "level": 8, "vocation": "Knight",
                                        "ismaincharacter": True, "outfitid": OUTFIT_HUMAN}],
                    },
                }
            body = json.dumps(reply).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            if verbose:
                super().log_message(*args)
    return Handler


def main():
    global verbose
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--http-port", type=int, default=8080)
    ap.add_argument("--game-port", type=int, default=7172)
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args()
    verbose = args.verbose
    world = World()
    world.add_creature("Sam", (103, 98, 7), 2, (OUTFIT_HUMAN, 0, 114, 114, 114), 150)
    threading.Thread(target=serve_game, args=(args.game_port, world), daemon=True).start()
    http = ThreadingHTTPServer(("127.0.0.1", args.http_port), make_http_handler(args.game_port))
    print(f"login service on http://127.0.0.1:{args.http_port}/login.php", flush=True)
    http.serve_forever()


if __name__ == "__main__":
    main()
