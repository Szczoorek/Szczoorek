# Quarry Works

A 3D heavy-equipment simulator for the browser. Drive an excavator, dump truck, wheel loader, bulldozer and farm tractor on a site where the ground and the water are simulated, not animated.

## Run it

```
npm start        # then open http://localhost:8080
npm test         # physics checks, about a minute
```

There is nothing to install or build: plain ES modules, with Three.js in `vendor/`. It needs a browser with WebGL 2 and Node 20 or newer for the server and tests.

## Controls

| Keys | Action |
| --- | --- |
| W S A D | Drive and steer |
| 1 to 5 | Switch machine |
| I K | Boom, arms, blade or dump body up / down |
| J L | Bucket curl / dump |
| O P | Excavator stick out / in, ripper or plough down / up |
| Q E | Swing the excavator cab |
| G | Dozer: hold blade height |
| C, T, N, M | View, time of day, rain, sound |
| R | Set a rolled machine upright |
| F1 | Full list |

Drag to look and scroll to zoom. Gamepads and touch screens work too.

## How the physics works

- **Soil** (`js/soil.js`): a 512 × 512 grid of 0.2 m cells, each with a compact and a loose layer, a mix of sand, clay-earth and gravel, and moisture. Digging swells soil by 20%, wheels and tracks press it back. Loose slopes avalanche at an angle of repose that depends on moisture; compact banks stand until they are undercut. Loose faces hold a little past that angle and then break away. Turned-over ground is lumpy, and its clods and grain run downhill with a slide.
- **Water** (`js/water.js`): the full shallow-water equations with Manning friction. Water keeps its momentum, so a surge runs ahead at the speed of a real dam break and waves run up the banks. Fast flow erodes the bed, carries silt and drops it where it slows, so a small notch in the dam becomes a breach.
- **Slides** (`js/soil.js`): a big collapse flows with momentum and friction. It takes a second or two, runs out over flat ground about as far as measured collapses do, and carries machines, rocks and barrels along. Sand under a track is held down by the weight on it, and sand that slides against a standing machine buries its tracks.
- **Groundwater** (`js/seep.js`): ponds and the creek feed a water table that spreads through sand and hardly through clay. A hole dug below it slowly fills, and its wet walls slump.
- **Falling material** (`js/grains.js`, `js/container.js`): soil and water in the air are parcels with real volume. Loads in buckets and bodies slide as the container tilts or accelerates, and spill over the edges.
- **Machines** (`js/machine.js`, `js/machines.js`): rigid chassis on wheels or tracks with traction from soil shear strength, jointed arms driven by force-limited hydraulics, and digging resistance from the soil in front of the cutting edge. The weight of a load shifts the balance, so machines can tip. Pivoting axles and walking beams keep wheels on rough ground, and one engine shares its power between driving and hydraulics.
- **Buckets**: a bucket takes in only the soil its edge sweeps through while it moves mouth first, slides level into a face, or lifts with the mouth up. Pressing or swinging the arm into sand pushes the sand aside, or props the machine up, and collects next to nothing.
- **Collisions** (`js/shapes.js`, `js/rigid.js`): every machine is built from solid boxes and cylinders that follow its moving arms, so a bucket can press on, push or hook another machine. Arms feel the contact and stall against it.
- **Loose objects** (`js/rigid.js`): rocks, logs, barrels, cones and crates collide, ride in buckets, and float or sink by buoyancy. In loose sand they sink until it can carry them, dig craters when they land, plough a track when pushed, and can be buried.
- **Ruts** (`js/machine.js`): wheels and tracks sink into loose soil by Bekker's pressure law, which costs speed. Soil that has been driven over stays firm, so the back wheels run easier in the front wheels' ruts.
- **Engines** (`js/engine.js`): a flywheel turned by a diesel torque curve, with a turbo that takes a moment to build boost. Wheeled machines have a torque converter and a gearbox that shifts by itself, tracked ones pump oil to their tracks. Heavy work pulls the revs down, steep hills cost gears, and black smoke shows when fuel arrives before the boost does.
- **Weight in motion** (`js/machine.js`): moving arms carry momentum, so a digger rocks when its boom stops and may creep on a steep face. The swing motor has limited torque, so a full bucket far out starts and stops slowly. When one track is about to lift, the tip guard stops the swing (B turns the driving aids off). Limited-slip axles share the drive when a wheel loses grip.
- **Materials** (`js/rigid.js`): steel, stone, wood, drums, rubber and tyres each have their own grip and bounce against each other.
- **Sound** (`js/audio.js`): all synthesised, no recordings. Each cylinder's firing pulse plays at the real engine speed through a fixed exhaust pipe and engine block, so the note climbs with the revs, crackles under load, and changes with each gear. Blows and scrapes come from the collision solver, with a different ring for each material, pitched by weight and placed where they happen. Pumps and gears growl instead of whistling, and slides, rolling objects and waterfalls sound from where they are. Track plates clack one by one. Sound takes time to reach you, so passing machines drop in pitch, distance, high ground and the cab dull it, and pit walls echo.

Machines left alone hold their parking brake. The excavator's bucket stops curling when a load is level, and wheeled loaders slow down while their arms are up. With a load or a raised bucket, the wheel loader also stops short of other machines until the bucket is high enough to clear them. It also watches its own lean: it eases off in turns, lowers its arms when it leans too far, won't drive further into the lean, and stops before its wheels reach ground that would lean it too far, including a bank that runs alongside. Hold the throttle and steer away and it finds its own way out: it takes the safe line closest to where you steer, backs up once or twice to turn on a narrow ledge, setting its wheels before it moves off, and reverses out of a dead end. Press B to turn these aids off.

The dump truck's tailgate stays shut on the move and swings open as the body rises.

Soil and water volumes are conserved, and the tests check that.
