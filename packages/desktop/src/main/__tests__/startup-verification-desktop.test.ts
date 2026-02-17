/**
 * Tests for desktop startup verification provider.
 *
 * The core backward-scan algorithm is tested in shared/src/storage/__tests__/startup-verification.test.ts.
 * These tests verify the desktop-specific provider wiring: that the provider correctly
 * reads activity files, vector clocks from the database, and deletion logs from disk.
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { verifyActivityLogsOnStartup } from '@notecove/shared';
import type { StartupVerificationProvider } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';

/**
 * Create a desktop-style provider using the real NodeFileSystemAdapter,
 * with vector clocks and deleted IDs injected (simulating DB queries).
 */
function createTestProvider(opts: {
  activityDir: string;
  deletionDir: string;
  fsAdapter: NodeFileSystemAdapter;
  vectorClocks: Map<string, Map<string, number>>;
  deletedIds?: Set<string>;
}): StartupVerificationProvider {
  const { activityDir, deletionDir, fsAdapter, vectorClocks } = opts;

  return {
    listActivityFiles: async () => {
      try {
        return await fsAdapter.listFiles(activityDir);
      } catch {
        return [];
      }
    },
    readActivityFile: async (filename: string) => {
      const filePath = fsAdapter.joinPath(activityDir, filename);
      const data = await fsAdapter.readFile(filePath);
      return new TextDecoder().decode(data);
    },
    getAllVectorClocks: async () => vectorClocks,
    getDeletedItemIds: async () => {
      const deletedIds = new Set<string>();

      // Read deletion log files from disk (same logic as production code)
      try {
        const files = await fsAdapter.listFiles(deletionDir);
        for (const file of files) {
          if (!file.endsWith('.log') && !file.endsWith('.deletions')) continue;
          try {
            const filePath = fsAdapter.joinPath(deletionDir, file);
            const data = await fsAdapter.readFile(filePath);
            const content = new TextDecoder().decode(data);
            for (const line of content.split('\n')) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              const parts = trimmed.split('|');
              if (parts.length === 4) {
                if (parts[1]) deletedIds.add(parts[1]);
              } else if (parts.length === 2) {
                if (parts[0]) deletedIds.add(parts[0]);
              }
            }
          } catch {
            // Skip unreadable files
          }
        }
      } catch {
        // Deletion dir may not exist
      }

      return deletedIds;
    },
  };
}

// Use sufficiently long IDs (>= 10 chars) for parseActivityFilename
const OWN_PROFILE = 'own-profile-id-1234';
const OWN_INSTANCE = 'own-instance-id-1234';
const OTHER_PROFILE = 'other-profile-id-5678';
const OTHER_INSTANCE = 'other-instance-id-5678';

describe('Desktop Startup Verification Provider', () => {
  let tmpDir: string;
  let activityDir: string;
  let deletionDir: string;
  let fsAdapter: NodeFileSystemAdapter;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'notecove-test-'));
    activityDir = join(tmpDir, 'activity');
    deletionDir = join(tmpDir, 'deleted');
    mkdirSync(activityDir, { recursive: true });
    mkdirSync(deletionDir, { recursive: true });
    fsAdapter = new NodeFileSystemAdapter();
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should return empty when no activity files exist', async () => {
    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(0);
  });

  it('should skip own instance activity files', async () => {
    const filename = `${OWN_PROFILE}.${OWN_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'note|note-abc-def-123|5\n');

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(0);
  });

  it('should detect stale notes with unmet sequences', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(
      join(activityDir, filename),
      'note|note-abc-def-123|5\nnote|note-abc-def-123|6\n'
    );

    // Vector clock says we only have sequence 3 from OTHER_INSTANCE
    const vectorClocks = new Map<string, Map<string, number>>();
    vectorClocks.set('note-abc-def-123', new Map([[OTHER_INSTANCE, 3]]));

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(1);
    expect(result[0]!.itemType).toBe('note');
    expect(result[0]!.itemId).toBe('note-abc-def-123');
    expect(result[0]!.expectedSequences.get(OTHER_INSTANCE)).toBe(6);
  });

  it('should return nothing when all sequences are satisfied', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'note|note-abc-def-123|5\n');

    const vectorClocks = new Map<string, Map<string, number>>();
    vectorClocks.set('note-abc-def-123', new Map([[OTHER_INSTANCE, 5]]));

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(0);
  });

  it('should handle task item types', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'task|task-abc-def-456|3\n');

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(), // No vector clock = unmet
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(1);
    expect(result[0]!.itemType).toBe('task');
    expect(result[0]!.itemId).toBe('task-abc-def-456');
  });

  it('should use singleton key "folders" for folder items', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'folder|0|2\n');

    // Folder vector clock satisfied
    const vectorClocks = new Map<string, Map<string, number>>();
    vectorClocks.set('folders', new Map([[OTHER_INSTANCE, 2]]));

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(0);
  });

  it('should use singleton key "projects" for project items', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'project|0|4\n');

    // No projects vector clock = unmet
    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(1);
    expect(result[0]!.itemType).toBe('project');
    expect(result[0]!.itemId).toBe('0');
  });

  it('should filter out deleted items from deletion log on disk', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(
      join(activityDir, filename),
      'note|note-alive-1234|3\nnote|note-deleted-5678|5\n'
    );

    // Write deletion log
    const deletionFile = `${OWN_PROFILE}.${OWN_INSTANCE}.log`;
    writeFileSync(join(deletionDir, deletionFile), 'note|note-deleted-5678|1700000000000|{}\n');

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(1);
    expect(result[0]!.itemId).toBe('note-alive-1234');
  });

  it('should handle old-format deletion log entries', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'note|old-note-id-12345|3\n');

    // Old format deletion: noteId|timestamp
    const deletionFile = `some-instance-id-1234.log`;
    writeFileSync(join(deletionDir, deletionFile), 'old-note-id-12345|1700000000000\n');

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(0);
  });

  it('should handle missing deletion directory gracefully', async () => {
    rmSync(deletionDir, { recursive: true, force: true });

    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'note|note-abc-def-123|3\n');

    const provider = createTestProvider({
      activityDir,
      deletionDir,
      fsAdapter,
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, OWN_PROFILE, OWN_INSTANCE);
    expect(result).toHaveLength(1);
  });
});
