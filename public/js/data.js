// Game data shared by the TV and the phones. Pure data: no imports, no DOM.

export const COLORS = ['#ff6b4a', '#4ab8ff', '#ffd23f', '#7ee06a', '#c98bff', '#ff8fc7', '#4fe0d0', '#f4f0e6'];

export const HEROES = {
  knight: { name: 'Knight', hp: 140, speed: 6.6, armor: 0.12, weapon: 'sword', ability: { name: 'Bulwark', cd: 11, desc: 'Shockwave that stuns, then a shield soaks damage for 4 s' } },
  barbarian: { name: 'Barbarian', hp: 125, speed: 6.9, armor: 0.05, weapon: 'greataxe', ability: { name: 'Whirlwind', cd: 10, desc: 'Spin through the pack for 2.5 s, unstoppable' } },
  mage: { name: 'Mage', hp: 90, speed: 6.7, armor: 0, weapon: 'firestaff', ability: { name: 'Meteor', cd: 12, desc: 'Call down a meteor on the thickest pack' } },
  rogue: { name: 'Rogue', hp: 95, speed: 7.8, armor: 0, weapon: 'daggers', ability: { name: 'Shadowstep', cd: 7, desc: 'Blink through enemies, cutting everything on the way' } },
  ranger: { name: 'Ranger', hp: 100, speed: 7.3, armor: 0, weapon: 'crossbow', ability: { name: 'Volley', cd: 10, desc: 'Rain bolts over a wide area for 2 s' } },
};

// kind: melee | bolt | orb | chain | homing | lob | boomerang
export const WEAPONS = {
  sword: { name: 'Hunter Sword', kind: 'melee', tier: 1, cost: 60, dmg: 24, cd: 0.42, range: 3.1, arc: 2.2, knock: 5, color: '#ffe2b0', desc: 'Quick slashes. Every third strike hits harder.' },
  daggers: { name: 'Twin Fangs', kind: 'melee', tier: 1, cost: 70, dmg: 14, cd: 0.21, range: 2.5, arc: 1.7, knock: 2, crit: 0.3, color: '#b9ffd8', desc: 'Very fast. High critical chance.' },
  greataxe: { name: 'Widowmaker', kind: 'melee', tier: 1, cost: 90, dmg: 58, cd: 0.95, range: 3.5, arc: 3.0, knock: 11, color: '#ffb27a', desc: 'Slow, brutal cleave that throws monsters back.' },
  greatsword: { name: 'Dawnbreaker', kind: 'melee', tier: 2, cost: 160, dmg: 48, cd: 0.68, range: 4.2, arc: 2.7, knock: 8, color: '#ffd75e', desc: 'Long reach. Every third swing sends out a wave of light.', wave: true },
  reaper: { name: 'Reaper Blade', kind: 'melee', tier: 3, cost: 260, dmg: 36, cd: 0.4, range: 3.4, arc: 2.4, knock: 4, leech: 2.5, color: '#ff4a6e', desc: 'Drinks life from everything it cuts.' },
  crossbow: { name: 'Heavy Crossbow', kind: 'bolt', tier: 1, cost: 80, dmg: 46, cd: 0.72, speed: 38, life: 0.8, pierce: 3, knock: 6, color: '#ffe9c0', desc: 'Bolts punch through three monsters.' },
  repeater: { name: 'Repeater', kind: 'bolt', tier: 2, cost: 150, dmg: 17, cd: 0.13, speed: 34, life: 0.7, pierce: 0, knock: 1.5, spread: 0.09, color: '#ffd9a0', desc: 'A stream of small bolts.' },
  scatter: { name: 'Scatterbow', kind: 'bolt', tier: 2, cost: 170, dmg: 15, cd: 0.85, speed: 30, life: 0.36, pierce: 1, count: 8, fan: 0.75, knock: 5, color: '#ffc46b', desc: 'Eight bolts at once. Devastating up close.' },
  axes: { name: 'Homeward Axe', kind: 'boomerang', tier: 2, cost: 160, dmg: 34, cd: 0.8, speed: 21, life: 0.62, knock: 4, color: '#9fd8ff', desc: 'Thrown axe that cuts on the way out and on the way back.' },
  bombs: { name: 'Powder Bombs', kind: 'lob', tier: 2, cost: 180, dmg: 78, cd: 1.05, speed: 15, radius: 4.2, knock: 12, color: '#ff9a3d', desc: 'Lobbed over walls. Big blast.' },
  firestaff: { name: 'Ember Staff', kind: 'orb', tier: 1, cost: 90, dmg: 34, cd: 0.62, speed: 21, life: 1.1, radius: 2.7, burn: 8, knock: 4, color: '#ff7a2e', desc: 'Fireballs that burst and set monsters alight.' },
  froststaff: { name: 'Winterbone Staff', kind: 'bolt', tier: 2, cost: 190, dmg: 13, cd: 0.5, speed: 26, life: 0.6, pierce: 1, count: 5, fan: 0.55, slow: 2.2, knock: 1, color: '#8fe4ff', desc: 'A fan of ice shards that slows what it hits.' },
  stormwand: { name: 'Storm Wand', kind: 'chain', tier: 3, cost: 280, dmg: 27, cd: 0.42, range: 12, jumps: 5, knock: 1, color: '#a9c8ff', desc: 'Lightning that leaps between monsters.' },
  tome: { name: 'Tome of Whispers', kind: 'homing', tier: 3, cost: 260, dmg: 24, cd: 0.5, speed: 17, life: 2.2, count: 3, knock: 2, color: '#c78bff', desc: 'Three spirits that hunt on their own.' },
};
export const TIER = ['', 'Common', 'Rare', 'Legendary'];
export const TIER_COLOR = ['#fff', '#d9c7a8', '#5cb8ff', '#ffab2e'];

export const BOONS = {
  might: { name: 'Might', icon: '⚔', desc: '+18% damage' },
  haste: { name: 'Quick Hands', icon: '⚡', desc: '+14% attack speed' },
  vigor: { name: 'Vigor', icon: '♥', desc: '+30 max health, and heal it' },
  swift: { name: 'Fleet Foot', icon: '➤', desc: '+9% move speed' },
  crit: { name: 'Keen Eye', icon: '✦', desc: '+12% critical chance' },
  leech: { name: 'Blood Pact', icon: '♦', desc: 'Heal 1 health per hit' },
  armor: { name: 'Iron Hide', icon: '⛨', desc: 'Take 10% less damage' },
  reach: { name: 'Long Shadow', icon: '◎', desc: '+15% reach and blast size' },
  multi: { name: 'Split Shot', icon: '⁂', desc: '+1 projectile on ranged weapons' },
  ember: { name: 'Ember Touch', icon: '✹', desc: 'Hits set monsters alight' },
  spark: { name: 'Static', icon: 'ϟ', desc: '18% chance to arc lightning on hit' },
  focus: { name: 'Focus', icon: '◈', desc: 'Ability recharges 18% faster' },
  regen: { name: 'Second Wind', icon: '❋', desc: 'Regain 1.5 health per second' },
  greed: { name: 'Greed', icon: '◉', desc: '+30% gold' },
};

export const MONSTERS = {
  minion: { name: 'Bonewalker', hp: 34, dmg: 8, speed: 3.5, r: 0.55, reach: 1.9, wind: 0.45, cd: 1.3, gold: 2, cost: 1, from: 1 },
  spider: { name: 'Gravecrawler', hp: 26, dmg: 7, speed: 5.6, r: 0.6, reach: 1.7, wind: 0.32, cd: 1.1, gold: 2, cost: 1.1, from: 2 },
  stalker: { name: 'Hollow Stalker', hp: 48, dmg: 13, speed: 5.0, r: 0.55, reach: 2.0, wind: 0.36, cd: 1.7, gold: 4, cost: 1.8, from: 3 },
  pumpkin: { name: 'Hex Gourd', hp: 30, dmg: 26, speed: 4.6, r: 0.7, reach: 2.2, wind: 0.75, cd: 9, gold: 3, cost: 1.6, from: 3 },
  mage: { name: 'Bone Conjurer', hp: 44, dmg: 12, speed: 2.9, r: 0.55, reach: 15, wind: 0.6, cd: 2.4, gold: 5, cost: 2.2, from: 4 },
  warrior: { name: 'Crypt Guard', hp: 120, dmg: 20, speed: 2.9, r: 0.7, reach: 2.5, wind: 0.6, cd: 1.7, gold: 7, cost: 3.4, from: 5, heavy: 1 },
  wraith: { name: 'Wraith', hp: 60, dmg: 14, speed: 4.1, r: 0.6, reach: 1.9, wind: 0.5, cd: 1.6, gold: 6, cost: 2.6, from: 6, ghost: 1 },
  king: { name: 'The Bone King', title: 'He never stayed buried', hp: 1700, dmg: 24, speed: 3.4, r: 1.5, reach: 5.4, wind: 0.8, cd: 1.1, gold: 80, boss: 1, heavy: 1 },
  brood: { name: 'The Broodmother', title: 'Every web leads back to her', hp: 2300, dmg: 26, speed: 4.4, r: 2.0, reach: 5, wind: 0.7, cd: 1.0, gold: 110, boss: 1, heavy: 1 },
  lich: { name: 'Vael, the Hollow Lich', title: 'The last light goes out with him', hp: 2100, dmg: 24, speed: 3.0, r: 1.2, reach: 18, wind: 0.7, cd: 1.0, gold: 150, boss: 1, heavy: 1 },
};
export const BOSS_ORDER = ['king', 'brood', 'lich'];
export const isBossWave = (w) => w % 5 === 0;

/** What a wave is made of. `rnd` returns 0..1, so tests can pass a fixed sequence. */
export function planWave(wave, players, rnd = Math.random) {
  const boss = isBossWave(wave) ? BOSS_ORDER[(wave / 5 - 1) % BOSS_ORDER.length] : null;
  let budget = (7 + wave * 3.4) * (0.65 + 0.35 * players) * (boss ? 0.45 : 1);
  const pool = Object.entries(MONSTERS).filter(([, m]) => !m.boss && m.from <= wave);
  const newest = pool.filter(([, m]) => m.from === wave).map(([k]) => k);
  const list = [...newest];
  for (const k of newest) budget -= MONSTERS[k].cost;
  while (budget > 0) {
    // Later monsters get likelier as waves go on, but bonewalkers never disappear.
    const w = pool.map(([, m]) => (m.from === 1 ? 2.2 : 1) / Math.sqrt(m.cost));
    let r = rnd() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < w.length - 1 && (r -= w[i]) > 0) i++;
    list.push(pool[i][0]);
    budget -= pool[i][1].cost;
  }
  return { boss, list, elites: wave >= 4 ? Math.min(1 + Math.floor((wave - 2) / 3), 5) : 0 };
}
export const hpScale = (wave, players, boss) => (1 + 0.11 * (wave - 1) + 0.011 * (wave - 1) ** 2) * (boss ? 0.6 + 0.55 * players : 1 + 0.12 * (players - 1));
export const dmgScale = (wave, players = 1) => (1 + 0.05 * (wave - 1) + 0.004 * (wave - 1) ** 2) * (1 + 0.05 * (players - 1));
