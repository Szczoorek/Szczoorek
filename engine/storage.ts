/** Persistence interface. The Node host uses SQLite; the browser demo and tests keep everything in memory. */
import type { Outfit, Skill, Slot } from '../shared/protocol.ts';

export type SavedItem = { k: string; n: number } | null;
export interface SavedPlayer {
  name: string; account: number; vocation: string; level: number; exp: number; hp: number; mana: number; food: number;
  x: number; y: number; z: number; outfit: Outfit; skills: Record<Skill, [number, number]>;
  equip: Partial<Record<Slot, SavedItem>>; bag: SavedItem[]; depot: SavedItem[];
  quests: Record<string, { state: 'active' | 'done'; kills: Record<string, number> }>;
  storage: Record<string, unknown>; muted: number;
}
export interface CharacterSummary { name: string; level: number; vocation: string; outfit: Outfit; }
export interface MapEdit { x: number; y: number; z: number; ground?: string; object?: string; }

export interface Storage {
  account(name: string): { id: number; hash: string } | null;
  createAccount(name: string, hash: string): number;
  characters(account: number): CharacterSummary[];
  load(name: string): SavedPlayer | null;
  save(players: SavedPlayer[]): void;
  highscores(limit: number): CharacterSummary[];
  mapEdits(): MapEdit[];
  saveMapEdit(edit: MapEdit): void;
  close(): void;
}

export class MemoryStorage implements Storage {
  private accounts = new Map<string, { id: number; hash: string }>();
  private players = new Map<string, string>();
  private edits: MapEdit[] = [];
  account(name: string) { return this.accounts.get(name.toLowerCase()) ?? null; }
  createAccount(name: string, hash: string) { const id = this.accounts.size + 1; this.accounts.set(name.toLowerCase(), { id, hash }); return id; }
  characters(account: number) { return [...this.players.values()].map(p => JSON.parse(p) as SavedPlayer).filter(p => p.account === account); }
  load(name: string) { const p = this.players.get(name.toLowerCase()); return p ? JSON.parse(p) as SavedPlayer : null; }
  save(list: SavedPlayer[]) { for (const p of list) this.players.set(p.name.toLowerCase(), JSON.stringify(p)); }
  highscores(limit: number) { return [...this.players.values()].map(p => JSON.parse(p) as SavedPlayer).sort((a, b) => b.exp - a.exp).slice(0, limit); }
  mapEdits() { return this.edits; }
  saveMapEdit(e: MapEdit) { this.edits.push(e); }
  close() {}
}
