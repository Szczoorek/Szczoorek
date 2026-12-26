# Gravewood Hunt

A co-op 3D monster hunt for one big screen and up to eight phones. The TV shows the game, every phone is a controller, and the woods get worse with every wave.

## Play

You need [Node.js](https://nodejs.org) 18 or newer on a computer connected to the TV (HDMI, or a browser on the TV itself).

```sh
npm install
npm start
```

1. Open `http://localhost:3000` on the big screen. Press **F** for full screen and click once for sound.
2. On the same Wi-Fi, scan the QR code with each phone, pick a name and a hunter.
3. Anyone presses **Start the hunt**.

Phones can't connect? Allow Node through the computer's firewall, and check that the Wi-Fi isn't a guest network that keeps devices apart. If the QR code shows the wrong address, set it yourself: `PUBLIC_URL=http://192.168.1.20:3000 npm start`. Use another port with `PORT=8080 npm start`.

To host it online, run the same server on any Node host that supports WebSockets. Behind HTTPS the phones' screens also stay awake during the hunt.

## Controls

| | Phone | Keyboard (press Enter in the lobby) |
|---|---|---|
| Move | Left thumb | WASD |
| Attack | Hold the right stick, drag to aim; without dragging it aims for you | Mouse |
| Dodge | Dodge | Space |
| Ability | The ringed button | E |
| Swap weapon | Swap | Q |
| Pick up, open, use shrine | The button that appears | R |

On the TV: **F** full screen, **M** mute, **G** graphics quality (low to ultra; it starts on automatic).

## The hunt

- **5 hunters**, each with an ability: Knight, Barbarian, Mage, Rogue, Ranger.
- **14 weapons**: blades, axes, crossbows, bombs, staves and a tome. Buy them at camp, or find them in chests and on elites. You carry two.
- **7 monsters**, new ones up to wave 6, plus **3 bosses** every fifth wave: the Bone King, the Broodmother and Vael the Hollow Lich.
- **7 places** on a 248 × 248 m map: camp, graveyard, ruins, pumpkin farm, swamp, sunken altar and glowcap hollow.
- Between waves you get 30 seconds to choose a boon and shop. Stand next to a fallen friend to revive them. The hunt ends when everyone is down.

A phone that loses its connection, or a TV page that is reloaded, gets its place back. Reloading the TV starts a new hunt in the same room.

## Code

No build step. `server.js` serves the files and relays messages; the TV page runs the whole simulation.

| | |
|---|---|
| `public/js/data.js` | Hunters, weapons, boons, monsters, wave planning: change balance here |
| `public/js/game.js`, `player.js`, `enemy.js`, `combat.js` | Rules, monster and boss behaviour |
| `public/js/world.js`, `nav.js` | Map, collision, pathfinding |
| `public/js/gfx.js`, `fx.js`, `creatures.js` | Rendering, effects, characters |
| `public/js/audio.js` | All sound and music, synthesized in the browser |
| `public/js/pad.js` | The phone controller |

`npm test` runs the tests. `npm run assets` rebuilds the 3D packs from the original KayKit files (see `tools/build-assets.mjs`).

## Credits

Characters and props by [Kay Lousberg](https://kaylousberg.com) (KayKit, CC0). Fonts and libraries are listed in [public/assets/CREDITS.md](public/assets/CREDITS.md).
