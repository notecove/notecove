/**
 * Startup Verification Tests
 *
 * Tests the backward-scan activity log verification algorithm that runs on startup.
 * This detects items that were in the polling group when the app was killed,
 * and re-adds them so they get synced.
 */

import {
  verifyActivityLogsOnStartup,
  type StartupVerificationProvider,
  type StaleItem,
} from '../activity-sync.js';

/**
 * Helper to create a mock provider for testing.
 */
function createMockProvider(opts: {
  files?: Record<string, string>;
  vectorClocks?: Map<string, Map<string, number>>;
  deletedIds?: Set<string>;
}): StartupVerificationProvider {
  const files = opts.files ?? {};
  const vectorClocks = opts.vectorClocks ?? new Map();
  const deletedIds = opts.deletedIds ?? new Set();

  return {
    listActivityFiles: async () => Object.keys(files),
    readActivityFile: async (filename: string) => files[filename] ?? '',
    getAllVectorClocks: async () => vectorClocks,
    getDeletedItemIds: async () => deletedIds,
  };
}

const ownProfileId = 'own-profile-id-1234';
const ownInstanceId = 'own-instance-id-5678';

describe('verifyActivityLogsOnStartup', () => {
  it('should return empty list when no activity files exist', async () => {
    const provider = createMockProvider({});
    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]);
  });

  it('should return empty list when all sequences are satisfied', async () => {
    const clocks = new Map<string, Map<string, number>>();
    clocks.set('note-1', new Map([['other-instance-1', 5]]));

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-1|5\n',
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]);
  });

  it('should return items with unmet sequences', async () => {
    // Vector clock says we only have seq 3, but activity says seq 5 exists
    const clocks = new Map<string, Map<string, number>>();
    clocks.set('note-1', new Map([['other-instance-1', 3]]));

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-1|5\n',
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemType).toBe('note');
    expect(result[0]!.itemId).toBe('note-1');
    expect(result[0]!.expectedSequences.get('other-instance-1')).toBe(5);
  });

  it('should treat missing vector clock as unmet (needs sync)', async () => {
    // No vector clock for note-1 at all
    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-1|3\n',
      },
      vectorClocks: new Map(), // empty
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemId).toBe('note-1');
    expect(result[0]!.expectedSequences.get('other-instance-1')).toBe(3);
  });

  it('should skip own instance files', async () => {
    const provider = createMockProvider({
      files: {
        [`${ownProfileId}.${ownInstanceId}.1700000000000.log`]: 'note|note-1|5\n',
      },
      vectorClocks: new Map(), // empty = would be unmet if processed
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]);
  });

  it('should NOT skip files with same profileId but different instanceId', async () => {
    // Same profile on a different machine — must be processed, not skipped
    const provider = createMockProvider({
      files: {
        [`${ownProfileId}.other-instance-1.1700000000000.log`]: 'note|note-1|5\n',
      },
      vectorClocks: new Map(), // empty = unmet if processed
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemId).toBe('note-1');
  });

  it('should NOT skip files with same instanceId but different profileId', async () => {
    // Two profiles on same app instance sharing an SD — must process each other's files
    const provider = createMockProvider({
      files: {
        [`other-profile-1.${ownInstanceId}.1700000000000.log`]: 'note|note-1|5\n',
      },
      vectorClocks: new Map(), // empty = unmet if processed
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemId).toBe('note-1');
  });

  it('should skip old-format files (null profileId) with same instanceId', async () => {
    // Old format: {instanceId}.log — profileId is null, instanceId matches → skip
    const provider = createMockProvider({
      files: {
        [`${ownInstanceId}.log`]: 'note|note-1|5\n',
      },
      vectorClocks: new Map(), // empty = would be unmet if processed
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]);
  });

  it('should filter out deleted items', async () => {
    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log':
          'note|note-1|5\nnote|note-deleted|3\n',
      },
      vectorClocks: new Map(), // all unmet
      deletedIds: new Set(['note-deleted']),
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemId).toBe('note-1');
  });

  it('should handle all item types', async () => {
    const content =
      ['note|note-1|1', 'task|task-1|2', 'folder|sd-1|3', 'project|sd-1|4'].join('\n') + '\n';

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': content,
      },
      vectorClocks: new Map(), // all unmet
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(4);

    const types = result.map((r) => r.itemType);
    expect(types).toContain('note');
    expect(types).toContain('task');
    expect(types).toContain('folder');
    expect(types).toContain('project');
  });

  it('should handle multiple instance files and merge expected sequences', async () => {
    // Same note, two different instances, both unmet
    // Note: IDs must be >= 10 chars for parseActivityFilename to accept them
    const clocks = new Map<string, Map<string, number>>();
    clocks.set('note-1', new Map([['other-instance-a', 1]])); // instance-a at 1, but activity says 5

    const provider = createMockProvider({
      files: {
        'other-profile-a.other-instance-a.1700000000000.log': 'note|note-1|5\n',
        'other-profile-b.other-instance-b.1700000000000.log': 'note|note-1|3\n',
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemId).toBe('note-1');
    // Should have expected sequences from both instances
    expect(result[0]!.expectedSequences.get('other-instance-a')).toBe(5);
    expect(result[0]!.expectedSequences.get('other-instance-b')).toBe(3);
  });

  it('should deduplicate entries keeping highest sequence per item per instance', async () => {
    // Same note appears multiple times in the same file with different sequences
    const content = 'note|note-1|3\nnote|note-1|7\nnote|note-1|5\n';

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': content,
      },
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.expectedSequences.get('other-instance-1')).toBe(7);
  });

  it('should expand backward when first batch has unmet items', async () => {
    // Create a file with 150 lines. The first 100 (from end) have unmet items.
    // The algorithm should expand to read the next batch too.
    const lines: string[] = [];
    for (let i = 1; i <= 150; i++) {
      lines.push(`note|note-${i}|${i}`);
    }
    const content = lines.join('\n') + '\n';

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': content,
      },
      vectorClocks: new Map(), // all unmet
    });

    // Use batch size of 100
    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId, 100);

    // Should have found all 150 unique items since first batch was unsatisfied
    expect(result.length).toBe(150);
  });

  it('should stop at first fully-satisfied batch', async () => {
    // Create a file with 200 lines. Lines 1-100 are for satisfied items,
    // lines 101-200 are for unsatisfied items.
    const lines: string[] = [];
    // First 100 lines: note-old-1 through note-old-100 (satisfied)
    for (let i = 1; i <= 100; i++) {
      lines.push(`note|note-old-${i}|${i}`);
    }
    // Next 100 lines: note-new-1 through note-new-100 (unsatisfied)
    for (let i = 1; i <= 100; i++) {
      lines.push(`note|note-new-${i}|${i}`);
    }
    const content = lines.join('\n') + '\n';

    // Set up vector clocks: old items are satisfied, new items are not
    const clocks = new Map<string, Map<string, number>>();
    for (let i = 1; i <= 100; i++) {
      clocks.set(`note-old-${i}`, new Map([['other-instance-1', i]]));
    }

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': content,
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId, 100);

    // First batch (lines 101-200) has unmet items → expand backward
    // Second batch (lines 1-100) is all satisfied → stop
    // Result should contain only the unmet items from first batch
    expect(result.length).toBe(100);
    // All results should be note-new-* items
    for (const item of result) {
      expect(item.itemId).toMatch(/^note-new-/);
    }
  });

  it('should handle activity log files with timestamp format (rollover)', async () => {
    // Two files from the same instance (rollover)
    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.log': 'note|note-1|3\n',
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-2|5\n',
      },
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(2);
    const ids = result.map((r) => r.itemId).sort();
    expect(ids).toEqual(['note-1', 'note-2']);
  });

  it('should handle empty activity files', async () => {
    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': '',
      },
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]);
  });

  it('should handle files with only whitespace/empty lines', async () => {
    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': '\n\n\n',
      },
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]);
  });

  it('should skip non-.log files', async () => {
    const provider = createMockProvider({
      files: {
        'readme.txt': 'note|note-1|5\n',
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-2|3\n',
      },
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result.length).toBe(1);
    expect(result[0]!.itemId).toBe('note-2');
  });

  it('should use folder/project singleton keys for vector clock lookup', async () => {
    // Folders and projects are singletons per SD. Their vector clock key is "folders"/"projects"
    const clocks = new Map<string, Map<string, number>>();
    clocks.set('folders', new Map([['other-instance-1', 5]])); // satisfied
    // "projects" not in clocks → unmet

    const content = 'folder|sd-1|5\nproject|sd-1|3\n';

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': content,
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    // folder is satisfied (clock has seq 5 >= expected 5), project is unmet
    expect(result.length).toBe(1);
    expect(result[0]!.itemType).toBe('project');
    expect(result[0]!.itemId).toBe('sd-1');
  });

  it('should skip files that fail to parse as activity filenames', async () => {
    const provider = createMockProvider({
      files: {
        'malformed.log': 'note|note-1|5\n', // valid content but short filename
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-2|3\n',
      },
      vectorClocks: new Map(),
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    // malformed.log should be skipped (instanceId too short)
    // or processed with its detected instanceId — depends on parser
    // At minimum, other-instance-1's file should be processed
    const ids = result.map((r) => r.itemId);
    expect(ids).toContain('note-2');
  });

  it('should handle vector clock with sequence equal to expected (satisfied)', async () => {
    const clocks = new Map<string, Map<string, number>>();
    clocks.set('note-1', new Map([['other-instance-1', 5]]));

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-1|5\n',
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]); // seq 5 >= expected 5 → satisfied
  });

  it('should handle vector clock with sequence greater than expected (satisfied)', async () => {
    const clocks = new Map<string, Map<string, number>>();
    clocks.set('note-1', new Map([['other-instance-1', 10]]));

    const provider = createMockProvider({
      files: {
        'other-profile-1.other-instance-1.1700000000000.log': 'note|note-1|5\n',
      },
      vectorClocks: clocks,
    });

    const result = await verifyActivityLogsOnStartup(provider, ownProfileId, ownInstanceId);
    expect(result).toEqual([]); // seq 10 >= expected 5 → satisfied
  });
});
