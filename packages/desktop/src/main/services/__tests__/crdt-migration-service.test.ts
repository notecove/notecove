/**
 * CrdtMigrationService Tests (v3)
 *
 * Tests for the 4-step verified cross-SD migration protocol.
 * See ADR/architecture/cross-sd-migration-protocol.md for the protocol spec.
 *
 * v3 key properties:
 *   - Item X gets a NEW ID (Y) in the target SD
 *   - Source CRDT files are KEPT (soft delete: tombstone written, files not removed)
 *   - Mapping file written: {sourceSD}/moved/{type}/{X_id} → "{targetSdId}:{Y_id}"
 *   - No .moving marker
 */

import { join } from 'path';
import { getShardedPath } from '@notecove/shared';
import { CrdtMigrationService } from '../crdt-migration-service';
import type { CRDTManager } from '../../crdt/types';
import type { DeletionLogger } from '@notecove/shared';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

// Fixed test IDs — first two chars 'ab' so shard = a/b/
const SOURCE_SD_ID = 'source-sd-00-0000-0000-000000000000';
const TARGET_SD_ID = 'target-sd-00-0000-0000-000000000000';
const SOURCE_SD_PATH = '/path/to/source-sd';
const TARGET_SD_PATH = '/path/to/target-sd';
const ITEM_ID = 'ab000000-0000-0000-0000-000000000000'; // X
const NEW_ITEM_ID = 'ab111111-1111-1111-1111-111111111111'; // Y (new ID in target SD)
const TARGET_FOLDER_ID = 'folder000-0000-0000-0000-000000000000';

function itemDir(sdPath: string, baseDir: string, itemId: string): string {
  return join(sdPath, getShardedPath(baseDir, itemId));
}

describe('CrdtMigrationService', () => {
  let service: CrdtMigrationService;
  let mockCopyDir: jest.Mock;
  let mockWriteTextFile: jest.Mock;
  let mockDirExists: jest.Mock;
  let mockSdDirProvider: jest.Mock;
  let mockCrdtManager: Partial<CRDTManager> & {
    forceUnloadNote: jest.Mock;
    loadNote: jest.Mock;
    getNoteDoc: jest.Mock;
    unloadNote: jest.Mock;
  };
  let mockNoteDoc: {
    doc: { clientID: number };
    updateMetadata: jest.Mock;
    hasMetadata: jest.Mock;
    getMetadata: jest.Mock;
  };
  let mockDeletionLogger: jest.Mocked<Pick<DeletionLogger, 'recordDeletionWithVectorClock'>>;
  let mockDeletionLoggerProvider: jest.Mock;

  beforeEach(() => {
    mockCopyDir = jest.fn().mockResolvedValue(undefined);
    mockWriteTextFile = jest.fn().mockResolvedValue(undefined);
    mockDirExists = jest.fn().mockResolvedValue(false);

    mockSdDirProvider = jest.fn().mockImplementation((sdId: string) => {
      if (sdId === SOURCE_SD_ID) return Promise.resolve(SOURCE_SD_PATH);
      if (sdId === TARGET_SD_ID) return Promise.resolve(TARGET_SD_PATH);
      return Promise.resolve(null);
    });

    mockNoteDoc = {
      doc: { clientID: 0 },
      updateMetadata: jest.fn(),
      hasMetadata: jest.fn().mockReturnValue(true),
      getMetadata: jest.fn().mockReturnValue({ title: null, sdId: 'source-sd', modified: 1000 }),
    };

    mockCrdtManager = {
      forceUnloadNote: jest.fn(),
      loadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };

    mockDeletionLogger = {
      recordDeletionWithVectorClock: jest.fn().mockResolvedValue(undefined),
    };
    mockDeletionLoggerProvider = jest.fn().mockReturnValue(mockDeletionLogger);

    service = new CrdtMigrationService(
      mockCopyDir,
      mockWriteTextFile,
      mockDirExists,
      mockSdDirProvider,
      mockCrdtManager as unknown as CRDTManager,
      mockDeletionLoggerProvider
    );
  });

  // ─── Step 1: Copy CRDT files under new ID (Y) ────────────────────────────

  it('copies CRDT directory from source X path to target Y path (different IDs)', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    const src = itemDir(SOURCE_SD_PATH, 'notes', ITEM_ID);
    const dst = itemDir(TARGET_SD_PATH, 'notes', NEW_ITEM_ID);
    expect(mockCopyDir).toHaveBeenCalledWith(src, dst);
  });

  it('uses tasks/ directory for task migrations', async () => {
    await service.migrate({
      itemType: 'task',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    const src = itemDir(SOURCE_SD_PATH, 'tasks', ITEM_ID);
    const dst = itemDir(TARGET_SD_PATH, 'tasks', NEW_ITEM_ID);
    expect(mockCopyDir).toHaveBeenCalledWith(src, dst);
  });

  it('skips media copy when media dir does not exist', async () => {
    mockDirExists.mockResolvedValue(false);

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockCopyDir).toHaveBeenCalledTimes(1);
  });

  it('copies media/attachments from X path to Y path when media dir exists', async () => {
    mockDirExists.mockResolvedValue(true);

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockCopyDir).toHaveBeenCalledTimes(2);
    const [, secondCall] = mockCopyDir.mock.calls;
    expect(secondCall[0]).toContain(nativePath('media/notes'));
    expect(secondCall[0]).toContain(ITEM_ID);
    expect(secondCall[1]).toContain(nativePath('media/notes'));
    expect(secondCall[1]).toContain(NEW_ITEM_ID);
  });

  // ─── Step 2: Update Y's CRDT metadata + activity log ─────────────────────

  it('force-unloads X from memory before loading Y in target SD', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockCrdtManager.forceUnloadNote).toHaveBeenCalledWith(ITEM_ID, { skipSnapshot: true });
  });

  it('loads Y (new item ID) from target SD after copying files', async () => {
    const order: string[] = [];
    mockCopyDir.mockImplementation(() => {
      order.push('copy');
      return Promise.resolve();
    });
    mockCrdtManager.loadNote.mockImplementation(() => {
      order.push('load');
      return Promise.resolve();
    });

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockCrdtManager.loadNote).toHaveBeenCalledWith(NEW_ITEM_ID, TARGET_SD_ID, false);
    expect(order.indexOf('copy')).toBeLessThan(order.indexOf('load'));
  });

  it('loads Y with isTask=true for task migrations', async () => {
    await service.migrate({
      itemType: 'task',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockCrdtManager.loadNote).toHaveBeenCalledWith(NEW_ITEM_ID, TARGET_SD_ID, true);
  });

  it('updates Y CRDT metadata with targetSdId and targetFolderId', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        sdId: TARGET_SD_ID,
        folderId: TARGET_FOLDER_ID,
        modified: expect.any(Number),
      })
    );
  });

  it('updates Y CRDT metadata with null folderId when target folder is null', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: null,
    });

    expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ folderId: null })
    );
  });

  it('unloads Y to flush activity log (step 2 of protocol)', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockCrdtManager.unloadNote).toHaveBeenCalledWith(NEW_ITEM_ID);
  });

  // ─── Step 2.5: Write "[Moved] {title}" to X's CRDT ──────────────────────

  it('writes "[Moved] {title}" to X CRDT when title is provided', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
      title: 'Moving Note',
    });

    // loadNote should be called for both NEW_ITEM_ID (step 2) and ITEM_ID (step 2.5)
    expect(mockCrdtManager.loadNote).toHaveBeenCalledWith(ITEM_ID, SOURCE_SD_ID, false);
    // updateMetadata should be called with "[Moved] Moving Note" for X
    expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ title: '[Moved] Moving Note' })
    );
  });

  it('skips "[Moved]" CRDT write when title is not provided', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
      // no title
    });

    // loadNote should only be called for NEW_ITEM_ID (step 2), not ITEM_ID (step 2.5)
    expect(mockCrdtManager.loadNote).not.toHaveBeenCalledWith(ITEM_ID, SOURCE_SD_ID, false);
  });

  it('skips "[Moved]" CRDT write when X has no metadata', async () => {
    mockNoteDoc.hasMetadata.mockReturnValue(false);

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
      title: 'Moving Note',
    });

    // updateMetadata should only be called for Y (step 2), not for "[Moved]" on X (step 2.5)
    const callsWithMovedPrefix = mockNoteDoc.updateMetadata.mock.calls.filter((args: unknown[]) => {
      const meta = args[0] as Record<string, unknown>;
      const t = meta['title'];
      return typeof t === 'string' && t.startsWith('[Moved]');
    });
    expect(callsWithMovedPrefix).toHaveLength(0);
  });

  it('"[Moved]" CRDT write (step 2.5) happens AFTER Y metadata update and BEFORE mapping file', async () => {
    const order: string[] = [];
    mockCrdtManager.loadNote.mockImplementation((_id: string, _sdId: string) => {
      order.push(`load-${_id}`);
      return Promise.resolve();
    });
    mockCrdtManager.unloadNote.mockImplementation((_id: string) => {
      order.push(`unload-${_id}`);
      return Promise.resolve();
    });
    mockWriteTextFile.mockImplementation(() => {
      order.push('mapping');
      return Promise.resolve();
    });

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
      title: 'Moving Note',
    });

    const unloadY = order.indexOf(`unload-${NEW_ITEM_ID}`);
    const loadX25 = order.indexOf(`load-${ITEM_ID}`);
    const unloadX25 = order.indexOf(`unload-${ITEM_ID}`);
    const mapping = order.indexOf('mapping');

    // Y is unloaded (step 2), then X is loaded+unloaded (step 2.5), then mapping file (step 3)
    expect(unloadY).toBeLessThan(loadX25);
    expect(loadX25).toBeLessThan(unloadX25);
    expect(unloadX25).toBeLessThan(mapping);
  });

  // ─── Step 3: Soft-delete X (tombstone; source files KEPT) ────────────────

  it('writes deletion tombstone for X in source SD (soft delete)', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockDeletionLoggerProvider).toHaveBeenCalledWith(SOURCE_SD_ID);
    expect(mockDeletionLogger.recordDeletionWithVectorClock).toHaveBeenCalledWith(
      'note',
      ITEM_ID,
      expect.any(Number),
      expect.any(Object)
    );
  });

  it('writes tombstone for X with task type', async () => {
    await service.migrate({
      itemType: 'task',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(mockDeletionLogger.recordDeletionWithVectorClock).toHaveBeenCalledWith(
      'task',
      ITEM_ID,
      expect.any(Number),
      expect.any(Object)
    );
  });

  it('does NOT delete the source CRDT directory (soft delete, files kept)', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    // Service has no deleteDir — verify copyDir was only called for copy (not delete disguised as copy)
    // and writeTextFile was NOT called for the source CRDT dir (only for mapping file)
    const writeCalls = mockWriteTextFile.mock.calls;
    const sourceCrdtDir = itemDir(SOURCE_SD_PATH, 'notes', ITEM_ID);
    for (const [path] of writeCalls) {
      expect(path).not.toEqual(sourceCrdtDir);
    }
  });

  // ─── Step 4: Mapping file ─────────────────────────────────────────────────

  it('writes X→Y mapping file in source SD', async () => {
    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    const expectedPath = join(SOURCE_SD_PATH, 'moved', 'notes', ITEM_ID);
    const expectedContent = `${TARGET_SD_ID}:${NEW_ITEM_ID}`;
    expect(mockWriteTextFile).toHaveBeenCalledWith(expectedPath, expectedContent);
  });

  it('uses tasks/ in mapping path for task migrations', async () => {
    await service.migrate({
      itemType: 'task',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    const expectedPath = join(SOURCE_SD_PATH, 'moved', 'tasks', ITEM_ID);
    expect(mockWriteTextFile).toHaveBeenCalledWith(expectedPath, expect.stringContaining(':'));
  });

  // ─── Ordering invariants ──────────────────────────────────────────────────

  it('activity log (Y unload) happens BEFORE tombstone (step 2 before step 3)', async () => {
    const order: string[] = [];
    mockCrdtManager.unloadNote.mockImplementation(() => {
      order.push('unload');
      return Promise.resolve();
    });
    mockDeletionLogger.recordDeletionWithVectorClock.mockImplementation(() => {
      order.push('tombstone');
      return Promise.resolve();
    });

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(order.indexOf('unload')).toBeLessThan(order.indexOf('tombstone'));
  });

  it('mapping file written BEFORE tombstone (step 3 before step 4)', async () => {
    const order: string[] = [];
    mockDeletionLogger.recordDeletionWithVectorClock.mockImplementation(() => {
      order.push('tombstone');
      return Promise.resolve();
    });
    mockWriteTextFile.mockImplementation(() => {
      order.push('mapping');
      return Promise.resolve();
    });

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    // Mapping file must be written BEFORE tombstone so observing instances can
    // check for the mapping file and soft-delete rather than hard-delete.
    expect(order.indexOf('mapping')).toBeLessThan(order.indexOf('tombstone'));
  });

  it('CRDT copy happens BEFORE tombstone (step 1 before step 3)', async () => {
    const order: string[] = [];
    mockCopyDir.mockImplementation(() => {
      order.push('copy');
      return Promise.resolve();
    });
    mockDeletionLogger.recordDeletionWithVectorClock.mockImplementation(() => {
      order.push('tombstone');
      return Promise.resolve();
    });

    await service.migrate({
      itemType: 'note',
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    });

    expect(order.indexOf('copy')).toBeLessThan(order.indexOf('tombstone'));
  });

  // ─── Error cases ──────────────────────────────────────────────────────────

  it('throws if source SD path not found', async () => {
    mockSdDirProvider.mockImplementation((sdId: string) =>
      sdId === TARGET_SD_ID ? Promise.resolve(TARGET_SD_PATH) : Promise.resolve(null)
    );

    await expect(
      service.migrate({
        itemType: 'note',
        itemId: ITEM_ID,
        newItemId: NEW_ITEM_ID,
        sourceSdId: SOURCE_SD_ID,
        targetSdId: TARGET_SD_ID,
        targetFolderId: TARGET_FOLDER_ID,
      })
    ).rejects.toThrow();
  });

  it('throws if target SD path not found', async () => {
    mockSdDirProvider.mockImplementation((sdId: string) =>
      sdId === SOURCE_SD_ID ? Promise.resolve(SOURCE_SD_PATH) : Promise.resolve(null)
    );

    await expect(
      service.migrate({
        itemType: 'note',
        itemId: ITEM_ID,
        newItemId: NEW_ITEM_ID,
        sourceSdId: SOURCE_SD_ID,
        targetSdId: TARGET_SD_ID,
        targetFolderId: TARGET_FOLDER_ID,
      })
    ).rejects.toThrow();
  });

  describe('move guard', () => {
    const input = {
      itemType: 'note' as const,
      itemId: ITEM_ID,
      newItemId: NEW_ITEM_ID,
      sourceSdId: SOURCE_SD_ID,
      targetSdId: TARGET_SD_ID,
      targetFolderId: TARGET_FOLDER_ID,
    };

    function withGuard(guard: jest.Mock): CrdtMigrationService {
      return new CrdtMigrationService(
        mockCopyDir,
        mockWriteTextFile,
        mockDirExists,
        mockSdDirProvider,
        mockCrdtManager as unknown as CRDTManager,
        mockDeletionLoggerProvider,
        guard
      );
    }

    it('consults the guard with both SD paths and the confirmation flag before touching anything', async () => {
      const guard = jest.fn();
      await withGuard(guard).migrate({ ...input, confirmPlaintext: true });
      expect(guard).toHaveBeenCalledWith(SOURCE_SD_PATH, TARGET_SD_PATH, true);
    });

    it('defaults confirmation to false', async () => {
      const guard = jest.fn();
      await withGuard(guard).migrate(input);
      expect(guard).toHaveBeenCalledWith(SOURCE_SD_PATH, TARGET_SD_PATH, false);
    });

    it('a refusing guard aborts with no copy, mapping file, metadata change or tombstone', async () => {
      const guard = jest.fn(() => {
        throw new Error('refused');
      });
      await expect(withGuard(guard).migrate(input)).rejects.toThrow('refused');
      expect(mockCopyDir).not.toHaveBeenCalled();
      expect(mockWriteTextFile).not.toHaveBeenCalled();
      expect(mockCrdtManager.forceUnloadNote).not.toHaveBeenCalled();
      expect(mockCrdtManager.loadNote).not.toHaveBeenCalled();
      expect(mockDeletionLogger.recordDeletionWithVectorClock).not.toHaveBeenCalled();
    });
  });
});
