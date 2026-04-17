/**
 * SQLite Database Adapter using better-sqlite3
 *
 * Implements the DatabaseAdapter interface for Node.js using better-sqlite3.
 * This provides synchronous SQLite operations which are faster and simpler
 * than async alternatives in Node.js.
 */

// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-require-imports
const BetterSqlite3 = require('better-sqlite3');
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-require-imports
const sqliteVec = require('sqlite-vec');
import type { DatabaseAdapter } from '@notecove/shared';
import type BetterSqlite3Type from 'better-sqlite3';

/**
 * Transforms hashtags in text to a tokenizer-friendly format.
 * Converts #tag to __hashtag__tag so FTS5 can distinguish hashtags from plain words.
 */
function transformHashtags(text: string): string {
  // Match hashtags: # followed by word characters (letters, numbers, underscore)
  // This regex handles hashtags at word boundaries
  return text.replace(/#(\w+)/g, '__hashtag__$1');
}

/**
 * Transforms slash commands in text to a tokenizer-friendly format.
 * Converts /command to __slash__command so FTS5 can distinguish slash commands from plain words.
 */
function transformSlashCommands(text: string): string {
  // Match slash commands: / at word boundary followed by word characters
  // Use word boundary to avoid matching paths like file/path
  return text.replace(/(?:^|(?<=\s))\/(\w+)/g, '__slash__$1');
}

/**
 * Combined transformation for FTS indexing.
 * Applies all special character transformations for searchability.
 */
export function transformForFts(text: string): string {
  let result = text;
  result = transformHashtags(result);
  result = transformSlashCommands(result);
  return result;
}

export class BetterSqliteAdapter implements DatabaseAdapter {
  private db: BetterSqlite3Type.Database | null = null;

  constructor(private readonly dbPath: string) {}

  // eslint-disable-next-line @typescript-eslint/require-await
  async initialize(): Promise<void> {
    // better-sqlite3 is synchronous, so we just wrap in Promise
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    this.db = new BetterSqlite3(this.dbPath, {
      // Required for sqlite-vec extension loading. The extension is bundled
      // with the app (not user-supplied), so this is safe.
      // See ADR/security/electron-hardening.md for security context.
      enableLoadExtension: true,
    }) as BetterSqlite3Type.Database;
    // Enable foreign keys
    this.db.pragma('foreign_keys = ON');

    // Load sqlite-vec extension for vector similarity search.
    // require.resolve() inside Electron's ASAR environment returns a virtual path
    // like app.asar/node_modules/... — but db.loadExtension() calls dlopen(), a
    // native syscall that bypasses Electron's ASAR interception. We remap the path
    // to app.asar.unpacked/ where the actual file lives on disk.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    const rawVecPath: string = sqliteVec.getLoadablePath() as string;
    const vecPath = rawVecPath.replace(/\.asar([/\\])/, '.asar.unpacked$1');
    this.db.loadExtension(vecPath);

    // Register custom function for FTS transformation (handles hashtags, slash commands, etc.)
    // Named 'transform_hashtags' for backward compatibility with existing triggers
    this.db.function('transform_hashtags', transformForFts);
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async exec(sql: string, params: unknown[] = []): Promise<void> {
    this.ensureInitialized();
    // If params are provided, use prepare/run for single statement
    // If no params, use exec() which supports multiple statements
    if (params.length > 0) {
      const stmt = this.db!.prepare(sql);
      stmt.run(...params);
    } else {
      // exec() supports multiple statements and doesn't return results

      this.db!.exec(sql);
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async run(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    this.ensureInitialized();

    const stmt = this.db!.prepare(sql);
    const result = stmt.run(...params);
    return { changes: result.changes };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async get<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    this.ensureInitialized();

    const stmt = this.db!.prepare(sql);
    const result = stmt.get(...params);
    return (result as T) ?? null;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    this.ensureInitialized();

    const stmt = this.db!.prepare(sql);
    const results = stmt.all(...params);
    return results as T[];
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async beginTransaction(): Promise<void> {
    this.ensureInitialized();

    this.db!.exec('BEGIN TRANSACTION');
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async commit(): Promise<void> {
    this.ensureInitialized();

    this.db!.exec('COMMIT');
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async rollback(): Promise<void> {
    this.ensureInitialized();

    this.db!.exec('ROLLBACK');
  }

  /**
   * Returns the raw better-sqlite3 Database instance for callers that need
   * synchronous prepared-statement access (e.g. SqliteActivitySyncPersistence).
   * Use sparingly — prefer the async adapter methods for all other operations.
   */
  getDb(): BetterSqlite3Type.Database {
    this.ensureInitialized();
    return this.db!;
  }

  private ensureInitialized(): void {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
  }
}
