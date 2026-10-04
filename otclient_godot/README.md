# OTClient Godot: a Tibia 15.25 client for Godot 4.7

A port of the core of [OTClient](https://github.com/mehah/otclient) (C++/Lua) to
**Godot 4.7 / GDScript**. It targets **client version 15.25** and the same
servers OTClient 15.x connects to, such as [Canary](https://github.com/opentibiabr/canary).

![Game screen](docs/game.png)

| Night lighting | Login |
|---|---|
| ![Night](docs/night.png) | ![Login](docs/login.png) |

*These screenshots use the synthetic test sprites from `tools/make_test_assets.py`. Real Tibia sprites come from your own client install.*

## What is ported

| Area | OTClient source | Godot port |
|---|---|---|
| Packet I/O | `framework/net/inputmessage`, `outputmessage` | `scripts/net/input_message.gd`, `output_message.gd` |
| 14.05+ framing (block-count size, sequence numbers, padding byte, XTEA, raw-deflate compression) | `framework/net/protocol.cpp` | `scripts/net/connection.gd`, `xtea.gd`, `inflate.gd` |
| RSA login block | `framework/util/crypt.cpp` | `scripts/net/rsa.gd` (Montgomery bigint, no native code) |
| Web login (`login.php`, session key, worlds, characters) | `framework/net/httplogin.cpp`, `client_entergame` | `scripts/net/http_login.gd` |
| Game protocol 15.25: world-name prelude, challenge, login, pending/enter game, ping | `client/protocolgame*.cpp` | `scripts/net/protocol_game.gd` |
| Map, floor changes, tiles, items, creatures, movement, outfits, light, effects, missiles, text and talk messages, stats, skills (15.x layout), inventory, containers, channels, VIP, about 90 opcodes in all | `protocolgameparse.cpp` | `scripts/net/protocol_game.gd` |
| Assets: `catalog-content.json`, `appearances.dat` (protobuf), LZMA sprite sheets | `thingtypemanager.cpp`, `thingtype.cpp`, `spriteappearances.cpp` | `autoload/assets.gd`, `scripts/assets/*` (protobuf reader, LZMA decoder) |
| World model | `map.cpp`, `tile.cpp`, `creature.cpp`, `item.cpp` | `scripts/world/*` |
| Map rendering: floor visibility, diagonal draw order, stack order, elevation, walk animation, outfit colouring, addons, mounts, names, health bars, speech bubbles, animated text, light | `mapview.cpp`, `tile.cpp`, `creature.cpp`, `lightview.cpp`, outfit shader | `scripts/render/map_view.gd`, `sprite_drawer.gd` |
| UI: login, character list, game window, console with channels, inventory, containers, skills, VIP | `modules/client_entergame`, `game_*` | `scripts/ui/main.gd`, `item_slot.gd` |
| Walking, auto-walk path finding, look, use, attack, follow, chat | `game.cpp`, `map.cpp` (findPath) | `autoload/game.gd` |

The protocol has no length field per message, so an opcode the client cannot
parse makes the rest of that packet unreadable. In that case the client logs
the opcode once and skips the rest of the packet; the next packet is read
normally. Features that are **not ported yet** (and are skipped this way when a
server sends them): prey, store, market, imbuing, forge, wheel of destiny,
bestiary/bosstiary/cyclopedia, quest log, NPC trade window, party analyser,
modal dialogs, minimap, sounds, client-side pre-walk, and OTClient's Lua
module system and OTUI styles.

## Requirements

- **Godot 4.7** (standard build; GDScript only, no C# and no GDExtension).
- **Tibia 15.25 client assets**: the `assets` folder of an official 15.25
  client (`catalog-content.json`, `appearances-*.dat`, `sprites-*.bmp.lzma`,
  `assets.json.sha256`). These files are CipSoft's and are not included here.
- A **15.x server** with a web login service, e.g. Canary + MyAAC / Gesior /
  the Canary login server, configured for client 15.25.
- Python 3 (standard library only) for the optional tools.

## Running

1. Open `otclient_godot/` in Godot 4.7 and press Play, or run
   `godot --path otclient_godot`.
2. Under **Assets folder**, select the Tibia `assets` folder and click **Load**.
3. Enter the **Login URL** (for example `http://127.0.0.1/login.php`), your
   account e-mail and password, then click **Login**.
4. Pick a character and click **Enter Game**.

Settings are saved to `user://settings.cfg`. The password is saved only when
*Remember password* is checked.

### Faster sprite loading

The client can decode the LZMA sprite sheets itself. Each decoded sheet is
cached as a PNG in `user://sprite_cache`, but the first decode takes about a
second per sheet in GDScript. To convert every sheet in advance, run:

```sh
python3 tools/convert_sprites.py /path/to/Tibia/assets
```

This writes `<sheet>.png` next to each `<sheet>.bmp.lzma`. The client prefers
those PNG files.

### Server notes

- **RSA:** the client uses the standard OpenTibia public key, the same one as
  OTClient's `OTSERV_RSA`. You can set a different modulus as `rsa_modulus` in
  `user://settings.cfg`.
- **OS id:** the client reports OS id 11 (OTClient Windows). Canary then turns
  on sequenced packets, which this port requires.
- **Ports:** the game server host and port come from the login service's
  `externaladdressprotected` and `externalportprotected` fields.

### Controls

| Action | Input |
|---|---|
| Walk | Arrow keys, numpad, or WASD with Q/E/Z/C for diagonals |
| Turn | Ctrl + arrow key |
| Stop | Esc |
| Walk to a tile (auto-walk) | Left click |
| Look | Shift + left click, or middle click |
| Use, or attack a creature | Right click (Ctrl + left click also attacks or uses) |
| Follow | Ctrl + right click |
| Chat | Enter. Use `*name* text` for a private message. |

## Testing without a real server

`tools/mock_server.py` is a small server that speaks the 15.25 wire format,
including the HTTP login, challenge, RSA/XTEA, sequence numbers and deflate. It
serves a little map, an NPC, monsters, effects and chat.
`tools/make_test_assets.py` builds matching synthetic assets in the real 15.x
formats: protobuf `appearances.dat` and CipSoft-header LZMA sheets.

```sh
cd otclient_godot
python3 tests/gen_vectors.py                          # crypto/compression reference data
python3 tools/make_test_assets.py tests/fixture_assets
python3 tools/convert_sprites.py tests/fixture_assets
godot --headless --import

godot --headless -s tests/run_tests.gd                # unit tests (44 checks)
python3 tools/mock_server.py &                        # HTTP :8080, game :7172
godot --headless res://tests/e2e.tscn                 # end-to-end test (34 checks)
```

To play against the mock server, start it and run the project. Use the assets
folder `tests/fixture_assets`, the login URL `http://127.0.0.1:8080/login.php`
and any account and password. Chat commands: `rat`, `fire`, `dark`, `light`,
`exiva`.

The unit tests check XTEA, RSA, inflate and LZMA against Python's `zlib`,
`lzma` and big integers. They also cover protobuf decoding, packet framing
and the asset loader. The end-to-end test logs in through the real client code
and covers walking, auto-walk, chat, effects, combat, look, containers, light
and logout. `.github/workflows/otclient-godot.yml` runs all of these on every
push.

## Layout

```
otclient_godot/
  project.godot          Godot 4.7 project (GL Compatibility renderer)
  autoload/              ClientConfig, Assets, Game singletons
  scripts/net/           connection, crypto, inflate, HTTP login, ProtocolGame
  scripts/assets/        protobuf reader, appearances loader, sprite sheets, LZMA
  scripts/world/         Thing, Item, Creature, Effect, Missile, Tile, GameMap
  scripts/render/        MapView and sprite/outfit drawing
  scripts/ui/            screens and widgets
  tools/                 sprite converter, test-asset generator, mock server
  tests/                 unit, end-to-end and screenshot tests
```
