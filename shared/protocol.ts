/** Wire protocol. Bump PROTOCOL whenever a message layout changes. */
export const PROTOCOL = 1;

/** Client -> server */
export const C = {
  HELLO: 1, LOGIN: 2, REGISTER: 3, CREATE_CHAR: 4, ENTER: 5, LOGOUT: 6, PING: 7,
  WALK: 10, TURN: 11,
  ATTACK: 20, CAST: 21, SAY: 22,
  USE_ITEM: 30, USE_TILE: 31, MOVE_ITEM: 32, CLOSE_CONTAINER: 33,
  TALK: 40, TOPIC: 41, BUY: 42, SELL: 43, END_TALK: 44,
} as const;

/** Server -> client */
export const S = {
  HELLO: 1, AUTH: 2, ERROR: 3, CONTENT: 4, ENTER: 5, LEFT: 6, PONG: 7, TIME: 8,
  CHUNK: 10, CHUNK_DROP: 11, TILE: 12, TILE_ITEMS: 13,
  ADD: 20, REMOVE: 21, STEP: 22, TELEPORT: 23, TURN: 24, HEALTH: 25, ANIM: 26, APPEAR: 27,
  WALK_CANCEL: 31, TARGET: 32,
  EFFECT: 40, PROJECTILE: 41, FLOAT: 42,
  STATS: 50, SKILLS: 51, INVENTORY: 52, CONTAINER: 53, CONTAINER_CLOSE: 54, COOLDOWN: 55, CONDITIONS: 56, QUESTS: 57,
  CHAT: 60, NOTICE: 61, DIALOG: 62, SHOP: 63, DIALOG_CLOSE: 64, ZONE: 65,
} as const;

export const CHAT = { SAY: 0, YELL: 1, GLOBAL: 2, PRIVATE: 3, MONSTER: 4, NPC: 5, SPELL: 6, SYSTEM: 7 } as const;
export const KIND = { PLAYER: 0, MONSTER: 1, NPC: 2 } as const;
export const LOC = { EQUIP: 0, BAG: 1, CONTAINER: 2, GROUND: 3 } as const;
export const FLOAT = { DAMAGE: 0, HEAL: 1, MANA: 2, EXP: 3, BLOCK: 4, MISS: 5, LEVEL: 6 } as const;
export const SLOTS = ['head', 'neck', 'body', 'hand', 'offhand', 'legs', 'feet', 'ring'] as const;
export type Slot = (typeof SLOTS)[number];
export const SKILLS = ['melee', 'distance', 'shielding', 'magic'] as const;
export type Skill = (typeof SKILLS)[number];
export const ELEMENTS = ['physical', 'fire', 'ice', 'energy', 'earth', 'holy', 'death', 'heal'] as const;
export type Element = (typeof ELEMENTS)[number];
export const EFFECTS = ['hit', 'blood', 'block', 'fire', 'ice', 'energy', 'earth', 'holy', 'death', 'heal', 'poof', 'teleport', 'levelup', 'splash', 'buff'] as const;
export type Effect = (typeof EFFECTS)[number];
export const PROJECTILES = ['arrow', 'bolt', 'spear', 'rock', 'fire', 'ice', 'energy', 'earth', 'holy', 'death'] as const;
export type Projectile = (typeof PROJECTILES)[number];
/** Bit flags carried by each tile. */
export const TILE = { SAFE: 1, NO_LOGOUT: 2 } as const;
/** What the player wears, sent to other clients. Item ids, 0 = nothing. */
export interface Worn { hand: number; offhand: number; head: number; body: number; }
export interface Outfit { skin: number; hair: number; style: number; shirt: number; pants: number; boots: number; }
