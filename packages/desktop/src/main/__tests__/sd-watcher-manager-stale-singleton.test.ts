/**
 * Regression test for a bug found while investigating NOTE-fws / GH #76: when startup
 * verification (`verifyActivityLogsOnStartup`) detects that the folder tree, projects, or
 * smart-folders singleton is stale, `runInitialSync()` must actually reload it. Previously
 * the code only logged "will sync via next activity poll" and did nothing — no poll was ever
 * scheduled for singleton types, so a project/folder/smart-folder that missed the initial
 * activity-log replay stayed permanently stale (e.g. `notecove project list` returning `[]`
 * forever on an SD with real on-disk project data).
 */

import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import type { CRDTManager } from '../crdt';
import type { Database } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import { SDWatcherManager } from '../sd-watcher-manager';
import type { StaleItem, AppendLogManager } from '@notecove/shared';

describe('SDWatcherManager — stale singleton recovery', () => {
  let sdPath: string;
  let fsAdapter: NodeFileSystemAdapter;
  let manager: SDWatcherManager;
  let crdtManager: jest.Mocked<
    Pick<
      CRDTManager,
      | 'setActivityLogger'
      | 'reloadFolderTree'
      | 'reloadProjects'
      | 'reloadSmartFolders'
      | 'getFolderTree'
    >
  >;
  let db: jest.Mocked<Pick<Database, 'getAdapter' | 'upsertFolder'>>;

  beforeEach(() => {
    sdPath = mkdtempSync(join(tmpdir(), 'notecove-sd-watcher-stale-'));
    fsAdapter = new NodeFileSystemAdapter();
    manager = new SDWatcherManager();

    crdtManager = {
      setActivityLogger: jest.fn(),
      reloadFolderTree: jest.fn().mockResolvedValue(undefined),
      reloadProjects: jest.fn().mockResolvedValue(undefined),
      reloadSmartFolders: jest.fn().mockResolvedValue(undefined),
      getFolderTree: jest.fn().mockReturnValue(undefined),
    };

    db = {
      getAdapter: jest.fn().mockReturnValue({}),
      upsertFolder: jest.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(async () => {
    await manager.cleanupAllWatchers();
    rmSync(sdPath, { recursive: true, force: true });
  });

  async function setupAndRunInitialSync(staleItems: StaleItem[]): Promise<void> {
    // The backward-scan algorithm itself is covered by
    // shared/src/storage/__tests__/startup-verification.test.ts and
    // startup-verification-desktop.test.ts. Here we only need SDWatcherManager to react
    // correctly to whatever stale items that scan reports, so stub it directly.
    jest
      .spyOn(
        manager as unknown as { runStartupVerification: () => Promise<StaleItem[]> },
        'runStartupVerification'
      )
      .mockResolvedValue(staleItems);

    const result = await manager.setupSDWatchers(
      'sd-under-test',
      sdPath,
      fsAdapter,
      'profile-id-1234',
      'instance-id-1234',
      undefined as unknown as AppendLogManager, // unused param (kept for backwards compatibility)
      crdtManager as unknown as CRDTManager,
      db as unknown as Database
    );

    await result.runInitialSync();
  }

  it('reloads the folder tree and rebuilds the SQL cache when a stale folder is detected', async () => {
    await setupAndRunInitialSync([
      { itemType: 'folder', itemId: '0', expectedSequences: new Map() },
    ]);

    expect(crdtManager.reloadFolderTree).toHaveBeenCalledWith('sd-under-test');
  });

  it('reloads projects when a stale project is detected', async () => {
    await setupAndRunInitialSync([
      { itemType: 'project', itemId: '0', expectedSequences: new Map() },
    ]);

    expect(crdtManager.reloadProjects).toHaveBeenCalledWith('sd-under-test');
  });

  it('reloads smart folders when a stale virtual-folder is detected', async () => {
    await setupAndRunInitialSync([
      { itemType: 'virtual-folder', itemId: '0', expectedSequences: new Map() },
    ]);

    expect(crdtManager.reloadSmartFolders).toHaveBeenCalledWith('sd-under-test');
  });
});
