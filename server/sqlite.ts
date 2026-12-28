/** SQLite persistence using Node's built-in driver, so there is nothing to install. */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { CharacterSummary, MapEdit, SavedPlayer, Storage } from '../engine/storage.ts';

export class SqliteStorage implements Storage {
  private db: DatabaseSync;
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, fold TEXT NOT NULL UNIQUE, hash TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS players (fold TEXT PRIMARY KEY, name TEXT NOT NULL, account INTEGER NOT NULL REFERENCES accounts(id), level INTEGER NOT NULL, exp INTEGER NOT NULL, vocation TEXT NOT NULL, saved INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS players_account ON players(account);
      CREATE INDEX IF NOT EXISTS players_exp ON players(exp DESC);
      CREATE TABLE IF NOT EXISTS map_edits (x INTEGER, y INTEGER, z INTEGER, ground TEXT, object TEXT, PRIMARY KEY (x, y, z));
    `);
  }
  account(name: string) { return (this.db.prepare('SELECT id, hash FROM accounts WHERE fold = ?').get(name.toLowerCase()) as { id: number; hash: string } | undefined) ?? null; }
  createAccount(name: string, hash: string) { return Number(this.db.prepare('INSERT INTO accounts (name, fold, hash, created) VALUES (?, ?, ?, ?)').run(name, name.toLowerCase(), hash, Date.now()).lastInsertRowid); }
  private summary = (r: any): CharacterSummary => ({ name: r.name, level: r.level, vocation: r.vocation, outfit: JSON.parse(r.data).outfit });
  characters(account: number) { return this.db.prepare('SELECT name, level, vocation, data FROM players WHERE account = ? ORDER BY exp DESC').all(account).map(this.summary); }
  load(name: string) { const r = this.db.prepare('SELECT data FROM players WHERE fold = ?').get(name.toLowerCase()) as { data: string } | undefined; return r ? (JSON.parse(r.data) as SavedPlayer) : null; }
  save(list: SavedPlayer[]) {
    const q = this.db.prepare('INSERT INTO players (fold, name, account, level, exp, vocation, saved, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(fold) DO UPDATE SET level = excluded.level, exp = excluded.exp, saved = excluded.saved, data = excluded.data');
    this.db.exec('BEGIN');
    try {
      for (const p of list) q.run(p.name.toLowerCase(), p.name, p.account, p.level, Math.round(p.exp), p.vocation, Date.now(), JSON.stringify(p));
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  highscores(limit: number) { return this.db.prepare('SELECT name, level, vocation, data FROM players ORDER BY exp DESC LIMIT ?').all(limit).map(this.summary); }
  mapEdits() { return (this.db.prepare('SELECT x, y, z, ground, object FROM map_edits').all() as any[]).map(e => ({ x: e.x, y: e.y, z: e.z, ground: e.ground ?? undefined, object: e.object ?? undefined })); }
  saveMapEdit(e: MapEdit) {
    this.db.prepare('INSERT INTO map_edits (x, y, z, ground, object) VALUES (?, ?, ?, ?, ?) ON CONFLICT(x, y, z) DO UPDATE SET ground = coalesce(excluded.ground, ground), object = coalesce(excluded.object, object)').run(e.x, e.y, e.z, e.ground ?? null, e.object ?? null);
  }
  close() { this.db.close(); }
}
