/**
 * Regression test for a code-review finding (gh#131, activity-log-consumption ADR /
 * Top Issue #9): SDWatcherManager's startup-verification `getAllVectorClocks()` provider
 * queried note/folder/project sync state from the DB but never chat-channel sync state.
 * Because of that, every chat-channel activity-log entry looked permanently "unmet" on
 * every app startup (the lookup map simply had no entry for any channelId), forcing a
 * needless full re-poll of chat-channel history on every launch even when the channel's
 * CRDT state was already fully caught up.
 *
 * While fixing that, the same gap was found to pre-exist for 'reference' items (no bulk
 * sync-state lookup fed into getAllVectorClocks() for them either) - fixed in the same
 * pass and covered below too.
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import type { Database, StaleItem } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import { SDWatcherManager } from '../sd-watcher-manager';

const OWN_PROFILE = 'own-profile-id-1234';
const OWN_INSTANCE = 'own-instance-id-1234';
const OTHER_PROFILE = 'other-profile-id-5678';
const OTHER_INSTANCE = 'other-instance-id-5678';

describe('SDWatcherManager startup verification — chat-channel vector clocks', () => {
  let tmpDir: string;
  let activityDir: string;
  let deletionDir: string;
  let fsAdapter: NodeFileSystemAdapter;
  let manager: SDWatcherManager;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'notecove-chat-channel-vc-'));
    activityDir = join(tmpDir, 'activity');
    deletionDir = join(tmpDir, 'deleted');
    mkdirSync(activityDir, { recursive: true });
    mkdirSync(deletionDir, { recursive: true });
    fsAdapter = new NodeFileSystemAdapter();
    manager = new SDWatcherManager();
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeDb(
    chatChannelSyncStates: { channelId: string; vectorClock: string }[],
    referenceSyncStates: { referenceId: string; vectorClock: string }[] = []
  ): Database {
    return {
      getNoteSyncStatesBySd: jest.fn().mockResolvedValue([]),
      getFolderSyncState: jest.fn().mockResolvedValue(null),
      getChatChannelSyncStateRepository: jest.fn().mockReturnValue({
        getChatChannelSyncStatesBySd: jest.fn().mockResolvedValue(chatChannelSyncStates),
      }),
      getReferenceSyncStateRepository: jest.fn().mockReturnValue({
        getReferenceSyncStatesBySd: jest.fn().mockResolvedValue(referenceSyncStates),
      }),
    } as unknown as Database;
  }

  async function runVerification(db: Database): Promise<StaleItem[]> {
    return (
      manager as unknown as {
        runStartupVerification: (
          sdId: string,
          activityDir: string,
          deletionDir: string,
          fsAdapter: NodeFileSystemAdapter,
          db: Database,
          profileId: string,
          instanceId: string
        ) => Promise<StaleItem[]>;
      }
    ).runStartupVerification(
      'sd-under-test',
      activityDir,
      deletionDir,
      fsAdapter,
      db,
      OWN_PROFILE,
      OWN_INSTANCE
    );
  }

  it('does not report a chat-channel as stale once its DB-cached vector clock satisfies the activity log', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'chat-channel|channel-1|5\n');

    const db = makeDb([
      { channelId: 'channel-1', vectorClock: JSON.stringify({ [OTHER_INSTANCE]: 5 }) },
    ]);

    const result = await runVerification(db);
    expect(result).toHaveLength(0);
  });

  it('still reports a chat-channel as stale when the DB-cached vector clock is behind the activity log', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'chat-channel|channel-1|6\n');

    const db = makeDb([
      { channelId: 'channel-1', vectorClock: JSON.stringify({ [OTHER_INSTANCE]: 3 }) },
    ]);

    const result = await runVerification(db);
    expect(result).toHaveLength(1);
    expect(result[0]!.itemType).toBe('chat-channel');
    expect(result[0]!.itemId).toBe('channel-1');
  });

  it('does not report a reference as stale once its DB-cached vector clock satisfies the activity log', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'reference|reference-1|5\n');

    const db = makeDb(
      [],
      [{ referenceId: 'reference-1', vectorClock: JSON.stringify({ [OTHER_INSTANCE]: 5 }) }]
    );

    const result = await runVerification(db);
    expect(result).toHaveLength(0);
  });

  it('still reports a reference as stale when the DB-cached vector clock is behind the activity log', async () => {
    const filename = `${OTHER_PROFILE}.${OTHER_INSTANCE}.1700000000000.log`;
    writeFileSync(join(activityDir, filename), 'reference|reference-1|6\n');

    const db = makeDb(
      [],
      [{ referenceId: 'reference-1', vectorClock: JSON.stringify({ [OTHER_INSTANCE]: 3 }) }]
    );

    const result = await runVerification(db);
    expect(result).toHaveLength(1);
    expect(result[0]!.itemType).toBe('reference');
    expect(result[0]!.itemId).toBe('reference-1');
  });
});
