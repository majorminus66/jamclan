import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migration001 = readFileSync(join(__dirname, '../../migrations/0001_init.sql'), 'utf8');
const migration002 = readFileSync(join(__dirname, '../../migrations/0002_google_auth.sql'), 'utf8');
const migration003 = readFileSync(join(__dirname, '../../migrations/0003_rules_and_deadlines.sql'), 'utf8');
const migration004 = readFileSync(join(__dirname, '../../migrations/0004_music_league_pacing.sql'), 'utf8');
const migration005 = readFileSync(join(__dirname, '../../migrations/0005_groups_and_relationships.sql'), 'utf8');
const migration006 = readFileSync(join(__dirname, '../../migrations/0006_submission_note_visibility.sql'), 'utf8');
const migration007 = readFileSync(join(__dirname, '../../migrations/0007_login_lockout.sql'), 'utf8');

class MockD1PreparedStatement {
  private params: unknown[] = [];

  constructor(
    private db: DatabaseSync,
    private sql: string
  ) {}

  bind(...values: unknown[]) {
    this.params = values;
    return this as unknown as D1PreparedStatement;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...(this.params as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) {
      return (row[colName] as T) ?? null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const results = stmt.all(...(this.params as never[])) as T[];
    return {
      results,
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: results.length,
        rows_written: 0,
        last_row_id: 0,
        changed_db: false,
        changes: 0,
      },
    };
  }

  async run(): Promise<D1Result<Record<string, unknown>>> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...(this.params as never[]));
    return {
      results: [],
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: 0,
        rows_written: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
        changed_db: Number(info.changes) > 0,
        changes: Number(info.changes),
      },
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...(this.params as never[])) as Record<string, unknown>[];
    return rows.map((r) => Object.values(r)) as T[];
  }
}

export function createSqliteD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(migration001);
  sqlite.exec(migration002);
  sqlite.exec(migration003);
  sqlite.exec(migration004);
  sqlite.exec(migration005);
  sqlite.exec(migration006);
  sqlite.exec(migration007);

  return {
    prepare(query: string) {
      return new MockD1PreparedStatement(sqlite, query) as unknown as D1PreparedStatement;
    },
    async dump() {
      return new ArrayBuffer(0);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      const results: D1Result<T>[] = [];
      sqlite.exec('BEGIN;');
      try {
        for (const stmt of statements) {
          results.push((await stmt.run()) as D1Result<T>);
        }
        sqlite.exec('COMMIT;');
      } catch (err) {
        sqlite.exec('ROLLBACK;');
        throw err;
      }
      return results;
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;
}
