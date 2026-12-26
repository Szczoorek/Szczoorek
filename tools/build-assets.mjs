// Repacks the CC0 KayKit source packs into small bundles for the game.
// Usage: node tools/build-assets.mjs <folder containing the cloned KayKit repos>
// The output in public/assets is committed, so this is only needed to change what ships.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, mergeDocuments, unpartition } from '@gltf-transform/functions';
import { Document } from '@gltf-transform/core';
import fs from 'node:fs';
import path from 'node:path';

const SRC = process.argv[2];
if (!SRC) { console.error('Pass the folder that holds the cloned KayKit repos.'); process.exit(1); }
const OUT = new URL('../public/assets/', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const HERO = `${SRC}/kaykit-character-pack-adventures-1.0/addons/kaykit_character_pack_adventures`;
const SKEL = `${SRC}/kaykit-character-pack-skeletons-1.0/addons/kaykit_character_pack_skeletons`;
const HALL = `${SRC}/kaykit-halloween-bits-1.0/addons/kaykit_halloween_bits`;
const DUNG = `${SRC}/kaykit-dungeon-remastered-1.0/addons/kaykit_dungeon_remastered`;

const HERO_CLIPS = ['Idle', 'Unarmed_Idle', '2H_Melee_Idle', 'Running_A', 'Running_B', 'Running_Strafe_Left', 'Running_Strafe_Right', 'Walking_Backwards',
  '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Slice_Horizontal', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spinning',
  'Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Stab', '1H_Ranged_Shoot', '1H_Ranged_Aiming', '2H_Ranged_Shoot', '2H_Ranged_Aiming', 'Spellcast_Shoot', 'Spellcast_Raise', 'Spellcasting', 'Throw',
  'Block_Attack', 'Dodge_Forward', 'Cheer', 'Hit_A', 'Death_A', 'Lie_Idle', 'Lie_StandUp', 'Sit_Floor_Idle', 'Interact'];
const SKEL_CLIPS = ['Idle_Combat', 'Walking_D_Skeletons', 'Running_A', 'Running_C', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Jump_Chop',
  '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spinning', '2H_Melee_Idle', 'Dualwield_Melee_Attack_Stab', 'Unarmed_Melee_Attack_Punch_A', 'Spellcast_Shoot', 'Spellcast_Raise', 'Spellcast_Summon', 'Spellcasting',
  'Hit_A', 'Death_A', 'Death_C_Skeletons', 'Spawn_Ground_Skeletons', 'Taunt', 'Taunt_Longer', 'Block', 'Blocking', '2H_Ranged_Shoot', '2H_Ranged_Aiming'];
// Disposing an animation alone leaves its samplers (and their data) in the file.
const drop = (a) => { a.listChannels().forEach((c) => c.dispose()); a.listSamplers().forEach((x) => x.dispose()); a.dispose(); };
const isControl = (n) => /IK|control-/.test(n);

async function write(name, doc) {
  await doc.transform(dedup(), prune({ keepLeaves: true }), unpartition());
  await io.write(OUT + name, doc);
  console.log(name.padEnd(24), (fs.statSync(OUT + name).size / 1024).toFixed(0) + ' KB');
}

async function character(src, out) {
  const doc = await io.read(src);
  for (const a of doc.getRoot().listAnimations()) drop(a);
  // Held items are attached at runtime from weapons.glb.
  for (const n of doc.getRoot().listNodes()) if (/^handslot/.test(n.getName())) for (const c of n.listChildren()) c.dispose();
  await write(out, doc);
}

async function clips(src, out, keep) {
  const doc = await io.read(src);
  const root = doc.getRoot();
  const have = new Set(root.listAnimations().map((a) => a.getName()));
  for (const k of keep) if (!have.has(k)) throw new Error('missing clip ' + k);
  for (const a of root.listAnimations()) {
    if (!keep.includes(a.getName())) { drop(a); continue; }
    for (const c of a.listChannels()) {
      const n = c.getTargetNode();
      if (!n || isControl(n.getName()) || c.getTargetPath() === 'scale') { c.getSampler()?.dispose(); c.dispose(); }
    }
  }
  for (const n of root.listNodes()) { n.setMesh(null); n.setSkin(null); }
  for (const s of root.listSkins()) s.dispose();
  await doc.transform(resample({ tolerance: 5e-4 }));
  await write(out, doc);
}

async function bundle(out, files) {
  const doc = new Document();
  doc.createBuffer();
  const scene = doc.createScene('bundle');
  for (const [name, file] of files) {
    const part = await io.read(file);
    const map = mergeDocuments(doc, part);
    const holder = doc.createNode(name);
    scene.addChild(holder);
    for (const s of part.getRoot().listScenes()) {
      const ms = map.get(s);
      for (const c of ms.listChildren()) { ms.removeChild(c); holder.addChild(c); }
      ms.dispose();
    }
  }
  await write(out, doc);
}

fs.mkdirSync(OUT, { recursive: true });
for (const [s, o] of [['Knight', 'knight'], ['Barbarian', 'barbarian'], ['Mage', 'mage'], ['Rogue', 'rogue'], ['Rogue_Hooded', 'ranger']]) await character(`${HERO}/Characters/gltf/${s}.glb`, `hero-${o}.glb`);
for (const s of ['Minion', 'Warrior', 'Rogue', 'Mage']) await character(`${SKEL}/Characters/gltf/Skeleton_${s}.glb`, `skel-${s.toLowerCase()}.glb`);
await clips(`${HERO}/Characters/gltf/Knight.glb`, 'anim-hero.glb', HERO_CLIPS);
await clips(`${SKEL}/Characters/gltf/Skeleton_Minion.glb`, 'anim-skel.glb', SKEL_CLIPS);

const heroItems = ['arrow', 'axe_1handed', 'axe_2handed', 'crossbow_1handed', 'crossbow_2handed', 'dagger', 'shield_badge_color', 'shield_round_barbarian', 'smokebomb', 'spellbook_open', 'staff', 'sword_1handed', 'sword_2handed_color', 'wand'];
const skelItems = ['Skeleton_Arrow', 'Skeleton_Axe', 'Skeleton_Blade', 'Skeleton_Crossbow', 'Skeleton_Shield_Large_A', 'Skeleton_Shield_Small_A', 'Skeleton_Staff'];
await bundle('weapons.glb', [...heroItems.map((n) => [n, `${HERO}/Assets/gltf/${n}.gltf`]), ...skelItems.map((n) => [n, `${SKEL}/Assets/gltf/${n}.gltf`])]);

const skipHall = new Set(['floor_dirt', 'floor_dirt_small', 'coffin_decorated', 'tree_dead_large_decorated']);
const hall = fs.readdirSync(`${HALL}/Assets/gltf`).filter((f) => f.endsWith('.gltf')).map((f) => f.slice(0, -5)).filter((n) => !skipHall.has(n));
await bundle('forest.glb', hall.map((n) => [n, `${HALL}/Assets/gltf/${n}.gltf`]));

const dung = ['wall', 'wall_broken', 'wall_cracked', 'wall_corner', 'wall_endcap', 'wall_half', 'wall_half_endcap_sloped', 'wall_sloped', 'wall_pillar', 'wall_arched', 'wall_window_open', 'wall_archedwindow_open', 'wall_archedwindow_gated', 'wall_doorway_sides', 'column', 'pillar', 'pillar_decorated', 'rubble_half', 'rubble_large',
  'barrel_large', 'barrel_small_stack', 'box_large', 'box_small', 'box_stacked', 'crates_stacked', 'keg_decorated', 'torch_lit', 'torch_mounted', 'banner_patternA_red', 'banner_shield_red', 'banner_shield_blue', 'floor_tile_large', 'floor_tile_large_rocks', 'floor_tile_extralarge_grates', 'floor_tile_small_broken_A', 'floor_tile_small_weeds_A',
  'stairs_wide', 'trunk_large_A', 'coin_stack_small', 'coin', 'table_long_broken', 'table_medium_decorated_A', 'sword_shield', 'sword_shield_broken', 'barrier', 'barrier_column', 'stool', 'chair', 'bed_floor'];
await bundle('ruins.glb', dung.map((n) => [n, `${DUNG}/Assets/gltf/${n}.gltf.glb`]));
