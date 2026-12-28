import { KIND } from '../shared/protocol.ts';
import type { ConditionSpec, MonsterDef, NpcDef } from './content.ts';
import type { Pos } from './world/map.ts';
import type { NpcSpawn, SpawnPoint } from './world/generate.ts';

export interface Condition extends ConditionSpec { until: number; next: number; source: Creature | null; }

let nextId = 1;

export abstract class Creature {
  id = nextId++;
  abstract kind: number;
  abstract name: string;
  x = 0; y = 0; z = 0;
  dir = 4;
  hp = 1; maxHp = 1;
  speedBase = 4;
  /** Earliest time the next step may start. */
  nextStep = 0;
  nextAttack = 0;
  target: Creature | null = null;
  conditions: Condition[] = [];
  /** Damage taken per attacker id, used to share experience and loot rights. */
  damageBy = new Map<number, number>();
  removed = true;

  get pos(): Pos { return { x: this.x, y: this.y, z: this.z }; }
  get dead() { return this.hp <= 0; }
  get speed() {
    let s = this.speedBase;
    for (const c of this.conditions) if (c.type === 'haste') s *= 1 + c.amount / 100; else if (c.type === 'slow' || c.type === 'freeze') s *= Math.max(0.15, 1 - c.amount / 100);
    return s;
  }
  distance(o: Pos) { return this.z !== o.z ? Infinity : Math.max(Math.abs(this.x - o.x), Math.abs(this.y - o.y)); }
}

export class Monster extends Creature {
  kind = KIND.MONSTER;
  def: MonsterDef;
  spawn: SpawnPoint | null;
  master: Monster | null = null;
  minions = 0;
  path: number[] = [];
  nextThink = 0;
  nextVoice = 0;
  nextSummon = 0;
  attackAt: number[];
  returning = false;
  calmSince = 0;
  constructor(def: MonsterDef, spawn: SpawnPoint | null) {
    super();
    this.def = def;
    this.spawn = spawn;
    this.hp = this.maxHp = def.health;
    this.speedBase = def.speed;
    this.attackAt = def.attacks.map(() => 0);
  }
  get name() { return this.def.name; }
}

export class Npc extends Creature {
  kind = KIND.NPC;
  def: NpcDef;
  home: NpcSpawn;
  nextThink = 0;
  constructor(def: NpcDef, home: NpcSpawn) {
    super();
    this.def = def;
    this.home = home;
    this.speedBase = 2.2;
  }
  get name() { return this.def.name; }
}
