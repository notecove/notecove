/**
 * Database Test Utilities
 *
 * Shared setup and fixtures for database tests.
 * Extracted from database.test.ts for modularity.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import type { NoteCache, FolderCache, User, EntityId, ImageCache } from '@notecove/shared';

// ============================================================================
// Test Database Setup
// ============================================================================

export interface TestDatabaseContext {
  db: SqliteDatabase;
  dbPath: string;
}

/**
 * Create a test database instance.
 * Returns the database and path for cleanup.
 */
export async function createTestDatabase(): Promise<TestDatabaseContext> {
  const dbPath = join(tmpdir(), `test-${Date.now()}-${Math.random()}.db`);
  const adapter = new BetterSqliteAdapter(dbPath);
  const db = new SqliteDatabase(adapter);
  await db.initialize();
  return { db, dbPath };
}

/**
 * Clean up a test database.
 */
export async function cleanupTestDatabase(ctx: TestDatabaseContext): Promise<void> {
  await ctx.db.close();
  try {
    await rm(ctx.dbPath);
  } catch {
    // Ignore cleanup errors
  }
}

// ============================================================================
// Test Fixtures
// ============================================================================

/**
 * Create a test note fixture.
 */
export function createTestNote(overrides: Partial<NoteCache> = {}): NoteCache {
  return {
    id: 'note-1' as EntityId,
    title: 'Test Note',
    sdId: 'sd-1',
    folderId: 'folder-1' as EntityId,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    pinned: false,
    contentPreview: 'This is a test note',
    contentText: 'This is a test note with full content',
    listPosition: null,
    folderListPosition: null,
    headingsJson: null,
    ...overrides,
  };
}

/**
 * Create a test folder fixture.
 */
export function createTestFolder(overrides: Partial<FolderCache> = {}): FolderCache {
  return {
    id: 'folder-1' as EntityId,
    name: 'Test Folder',
    parentId: null,
    sdId: 'sd-1',
    order: 0,
    deleted: false,
    ...overrides,
  };
}

/**
 * Create a test user fixture.
 */
export function createTestUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1' as EntityId,
    username: 'testuser',
    lastSeen: Date.now(),
    ...overrides,
  };
}

/**
 * Create a test image fixture.
 */
export function createTestImage(overrides: Partial<ImageCache> = {}): ImageCache {
  return {
    id: 'image-1' as EntityId,
    sdId: 'sd-1',
    filename: 'test-image.png',
    width: 100,
    height: 100,
    size: 1000,
    mimeType: 'image/png',
    created: Date.now(),
    ...overrides,
  };
}

// ============================================================================
// Re-exports for convenience
// ============================================================================

export { SqliteDatabase } from '../database';
export { BetterSqliteAdapter } from '../adapter';
export type { NoteCache, FolderCache, User, EntityId, ImageCache } from '@notecove/shared';
