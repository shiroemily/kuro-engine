// Database layer — sql.js wrapper for world state persistence

import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let sqlJs: any = null;

async function getSqlJs() {
  if (!sqlJs) {
    const wasmPath = resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm');
    sqlJs = await initSqlJs({ locateFile: () => wasmPath });
  }
  return sqlJs;
}

export class GameDatabase {
  private db!: SqlJsDatabase;
  private dbPath: string;
  private ready = false;
  private inTransaction = false;

  constructor(dbPath?: string) {
    this.dbPath = dbPath ?? resolve(__dirname, '../../data/kuro-engine.db');
  }

  async init() {
    if (this.ready) return;

    const SQL = await getSqlJs();
    const dir = dirname(this.dbPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

    if (existsSync(this.dbPath)) {
      const buf = readFileSync(this.dbPath);
      this.db = new SQL.Database(buf);
    } else {
      this.db = new SQL.Database();
    }

    this.runMigrations();
    this.ready = true;
  }

  private runMigrations() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS worlds (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        setting TEXT DEFAULT '',
        lore TEXT DEFAULT '',
        rules TEXT DEFAULT '[]',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'minor',
        description TEXT DEFAULT '',
        personality TEXT DEFAULT '',
        stats TEXT DEFAULT '{}',
        relationships TEXT DEFAULT '{}',
        location_id TEXT,
        clothes TEXT DEFAULT '{}',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (world_id) REFERENCES worlds(id)
      );

      CREATE TABLE IF NOT EXISTS locations (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        connections TEXT DEFAULT '[]',
        characters TEXT DEFAULT '[]',
        features TEXT DEFAULT '[]',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (world_id) REFERENCES worlds(id)
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'narrative',
        description TEXT DEFAULT '',
        consequences TEXT DEFAULT '[]',
        timestamp TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (world_id) REFERENCES worlds(id)
      );

      CREATE TABLE IF NOT EXISTS state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        document TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS turns (
        session_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        document TEXT NOT NULL,
        PRIMARY KEY (session_id, sequence)
      );
      CREATE TABLE IF NOT EXISTS scene_memories (
        session_id TEXT NOT NULL,
        id TEXT NOT NULL,
        document TEXT NOT NULL,
        PRIMARY KEY (session_id, id)
      );
      CREATE TABLE IF NOT EXISTS checkpoints (
        session_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        phase TEXT NOT NULL,
        document TEXT NOT NULL,
        PRIMARY KEY (session_id, sequence, phase)
      );
      CREATE TABLE IF NOT EXISTS avatars (
        hash TEXT PRIMARY KEY,
        data TEXT NOT NULL
      );
    `);
    this.save();
  }

  run(sql: string, params: any[] = []): void {
    this.db.run(sql, params);
    if (!this.inTransaction) this.save();
  }

  transaction(work: () => void): void {
    if (this.inTransaction) throw new Error('Nested transactions are not supported');
    this.inTransaction = true;
    this.db.run('BEGIN');
    let committed = false;
    try {
      work();
      this.db.run('COMMIT');
      committed = true;
      this.save();
    } catch (error) {
      if (!committed) {
        try {
          this.db.run('ROLLBACK');
        } catch {
          // SQLite may have already rolled back on certain errors
        }
      } else {
        this.db.close();
        this.db = existsSync(this.dbPath)
          ? new sqlJs.Database(readFileSync(this.dbPath))
          : new sqlJs.Database();
      }
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  vacuum(): void {
    if (this.inTransaction) throw new Error('Cannot VACUUM inside a transaction');
    this.db.run('VACUUM');
    this.save();
  }

  get(sql: string, params: any[] = []): Record<string, any> | null {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    let result: Record<string, any> | null = null;
    if (stmt.step()) {
      const columns = stmt.getColumnNames();
      const values = stmt.get();
      result = {};
      columns.forEach((c: string, i: number) => { (result as any)[c] = values[i]; });
    }
    stmt.free();
    return result;
  }

  all(sql: string, params: any[] = []): Record<string, any>[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const results: Record<string, any>[] = [];
    while (stmt.step()) {
      const columns = stmt.getColumnNames();
      const values = stmt.get();
      const row: Record<string, any> = {};
      columns.forEach((c: string, i: number) => { row[c] = values[i]; });
      results.push(row);
    }
    stmt.free();
    return results;
  }

  save(): void {
    const dir = dirname(this.dbPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const data = this.db.export();
    const temporaryPath = this.dbPath + '.tmp';
    writeFileSync(temporaryPath, data);
    renameSync(temporaryPath, this.dbPath);
  }

  close(): void {
    this.save();
    this.db.close();
    this.ready = false;
  }
}
