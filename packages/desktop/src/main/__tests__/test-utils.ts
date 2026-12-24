/**
 * Main Process Test Utilities
 *
 * Re-exports mock factories from handler test-utils for use in non-handler main process tests.
 * Also provides additional helpers specific to main process testing.
 */

// Re-export common mock factories from handler test-utils
export {
  createMockDatabase,
  createMockCRDTManager,
  createMockConfigManager,
  createMockAppendLogManager,
  createMockDiagnosticsManager,
  createMockFolderTree,
  createMockNoteDoc,
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  clearMockNodeFs,
  getMockNodeFsStore,
  type MockDatabase,
  type MockCRDTManager,
  type MockConfigManager,
  type MockAppendLogManager,
  type MockDiagnosticsManager,
  type MockFolderTreeDoc,
  type MockNoteDoc,
  type AllMocks,
} from '../ipc/__tests__/handlers/test-utils';

import type { Database, AppendLogManager, ActivityLogger, DatabaseAdapter } from '@notecove/shared';
import type { BrowserWindow } from 'electron';
import type { SqliteDatabase } from '../database/database';
import { createMockDatabase, type MockDatabase } from '../ipc/__tests__/handlers/test-utils';

/**
 * Create a mock Database and cast it to the Database type.
 * Replaces: `{ getState: jest.fn(), ... } as unknown as Database`
 *
 * Use this when you need a Database-typed object directly (e.g., passing to a constructor).
 */
export function createMockDatabaseAsReal(overrides?: Partial<MockDatabase>): Database {
  const mock = createMockDatabase();
  if (overrides) {
    Object.assign(mock, overrides);
  }
  return mock as unknown as Database;
}

/**
 * Create a mock AppendLogManager for CRDT tests.
 * Replaces: `{ loadNote: jest.fn(), ... } as unknown as jest.Mocked<AppendLogManager>`
 */
export function createMockAppendLogManagerForCRDT(
  overrides?: Record<string, jest.Mock>
): jest.Mocked<AppendLogManager> {
  const mock = {
    loadNote: jest.fn().mockResolvedValue({ doc: {}, vectorClock: {} }),
    writeNoteUpdate: jest.fn().mockResolvedValue({ sequence: 1, offset: 0, file: 'test.crdtlog' }),
    loadFolderTree: jest.fn().mockResolvedValue({ doc: {} }),
    writeFolderUpdate: jest.fn().mockResolvedValue(1),
    saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    loadTask: jest.fn().mockResolvedValue({ doc: {}, vectorClock: {} }),
    writeTaskUpdate: jest.fn().mockResolvedValue({ sequence: 1, offset: 0, file: 'test.crdtlog' }),
    getNoteVectorClock: jest.fn().mockReturnValue({}),
    writeNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    getSDPath: jest.fn().mockReturnValue('/mock/sd/path'),
    ...overrides,
  };
  return mock as unknown as jest.Mocked<AppendLogManager>;
}

/**
 * Create a mock SqliteDatabase for CRDT tests.
 * Replaces: `{ getNote: jest.fn(), ... } as unknown as jest.Mocked<SqliteDatabase>`
 */
export function createMockSqliteDatabase(
  overrides?: Record<string, jest.Mock | Record<string, jest.Mock>>
): jest.Mocked<SqliteDatabase> {
  const mock = {
    getNote: jest.fn().mockResolvedValue({ sdId: 'default' }),
    getNotes: jest.fn().mockResolvedValue([]),
    getTaskRepository: jest.fn().mockReturnValue({
      getTask: jest.fn().mockResolvedValue(null),
    }),
    ...overrides,
  };
  return mock as unknown as jest.Mocked<SqliteDatabase>;
}

/**
 * Create a mock ActivityLogger for CRDT tests.
 * Replaces: `{ recordNoteActivity: jest.fn(), ... } as unknown as jest.Mocked<ActivityLogger>`
 */
export function createMockActivityLogger(
  overrides?: Record<string, jest.Mock>
): jest.Mocked<ActivityLogger> {
  const mock = {
    recordActivity: jest.fn().mockResolvedValue(undefined),
    recordActivityWithRetry: jest.fn().mockResolvedValue(undefined),
    recordMediaActivity: jest.fn().mockResolvedValue(undefined),
    recordNoteActivity: jest.fn().mockResolvedValue(undefined),
    recordTaskActivity: jest.fn().mockResolvedValue(undefined),
    recordFolderActivity: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return mock as unknown as jest.Mocked<ActivityLogger>;
}

/**
 * Create a mock BrowserWindow for tests.
 * Replaces: `{ getBounds: jest.fn(), ... } as unknown as jest.Mocked<BrowserWindow>`
 */
export function createMockBrowserWindow(
  overrides?: Record<string, jest.Mock | unknown>
): jest.Mocked<BrowserWindow> {
  const mock = {
    getBounds: jest.fn().mockReturnValue({ x: 100, y: 100, width: 800, height: 600 }),
    setBounds: jest.fn(),
    getPosition: jest.fn().mockReturnValue([100, 100]),
    getSize: jest.fn().mockReturnValue([800, 600]),
    isMaximized: jest.fn().mockReturnValue(false),
    isMinimized: jest.fn().mockReturnValue(false),
    isFullScreen: jest.fn().mockReturnValue(false),
    on: jest.fn(),
    removeListener: jest.fn(),
    webContents: {
      id: 1,
      send: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
    },
    isDestroyed: jest.fn().mockReturnValue(false),
    id: 1,
    ...overrides,
  };
  return mock as unknown as jest.Mocked<BrowserWindow>;
}

/**
 * Create a mock DatabaseAdapter for repository tests.
 * Replaces: `{ exec: jest.fn(), get: jest.fn(), ... } as unknown as DatabaseAdapter`
 */
export function createMockDatabaseAdapter(
  overrides?: Record<string, jest.Mock>
): jest.Mocked<DatabaseAdapter> {
  const mock = {
    initialize: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
    exec: jest.fn().mockResolvedValue(undefined),
    run: jest.fn().mockResolvedValue({ changes: 0 }),
    get: jest.fn().mockResolvedValue(null),
    all: jest.fn().mockResolvedValue([]),
    beginTransaction: jest.fn().mockResolvedValue(undefined),
    commit: jest.fn().mockResolvedValue(undefined),
    rollback: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return mock as unknown as jest.Mocked<DatabaseAdapter>;
}
