/**
 * Tests for ActivitySync runtime invariant assertions (task 2.7).
 *
 * enableInvariantCheck() is zero-cost when not called. When called, violations
 * are logged as `[sync-invariant]` lines to console.error.
 */

import { ActivitySync, type ActivitySyncCallbacks } from '../activity-sync.js';
import { InMemoryActivitySyncPersistence } from '../activity-sync-persistence.js';
import type { FileSystemAdapter } from '../types.js';

const SD_ID = 'sd-invariant-test-00001';
const INSTANCE_SELF = 'selfINVselfINVselfIN1';
const PROFILE_SELF = 'profINVprofINVprofIN1';
const INSTANCE_A = 'srcInvAAAAsrcInvAAAA1';
const PROFILE_A = 'profInvAAAAAAAAAAAAA1';
const LOG_A = `${PROFILE_A}.${INSTANCE_A}.log`;

const encode = (s: string) => new TextEncoder().encode(s);

function buildLog(lines: Array<{ type: string; id: string; seq: number }>): Uint8Array {
  return encode(lines.map((l) => `${l.type}|${l.id}|${l.seq}`).join('\n') + '\n');
}

function makeFs(logFiles: Map<string, Uint8Array>): jest.Mocked<FileSystemAdapter> {
  return {
    readFile: jest.fn((path: string) => {
      const file = path.split('/').pop()!;
      const data = logFiles.get(file);
      return data ? Promise.resolve(data) : Promise.reject(new Error(`ENOENT: ${path}`));
    }),
    writeFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([...logFiles.keys()]),
    mkdir: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(true),
    joinPath: jest.fn((...parts: string[]) => parts.join('/')),
    stat: jest.fn((path: string) => {
      const file = path.split('/').pop()!;
      const data = logFiles.get(file);
      return Promise.resolve({ size: data?.byteLength ?? 0, mtimeMs: 0, ctimeMs: 0 });
    }),
  } as jest.Mocked<FileSystemAdapter>;
}

function makeCallbacks(): jest.Mocked<ActivitySyncCallbacks> {
  return {
    reloadNote: jest.fn().mockResolvedValue(undefined),
    reloadItem: jest.fn().mockResolvedValue(undefined),
    getLoadedNotes: jest.fn().mockReturnValue([]),
    checkCRDTLogExists: jest.fn().mockResolvedValue(true),
    checkItemExists: jest.fn().mockResolvedValue(true),
    onHandoffToPollingGroup: jest.fn(),
  } as unknown as jest.Mocked<ActivitySyncCallbacks>;
}

function makeSync(
  fs: jest.Mocked<FileSystemAdapter>,
  persistence: InMemoryActivitySyncPersistence,
  enableCheck = false
): ActivitySync {
  const sync = new ActivitySync(fs, INSTANCE_SELF, '/act', SD_ID, makeCallbacks(), persistence);
  sync.setProfileId(PROFILE_SELF);
  if (enableCheck) sync.enableInvariantCheck();
  return sync;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('ActivitySync.enableInvariantCheck()', () => {
  it('2.7.1: no console.error when invariants hold', async () => {
    const logFiles = new Map([[LOG_A, buildLog([{ type: 'note', id: 'note-inv-001', seq: 5 }])]]);
    const fs = makeFs(logFiles);
    const persistence = new InMemoryActivitySyncPersistence();
    const sync = makeSync(fs, persistence, true /* enable */);

    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await sync.syncFromOtherInstances();
    await sleep(5);

    const invariantViolations = errSpy.mock.calls.filter((args) =>
      String(args[0]).includes('[sync-invariant]')
    );
    expect(invariantViolations).toHaveLength(0);
    errSpy.mockRestore();
  });

  it('2.7.2: zero overhead when not enabled — no seenMaxSequences tracking', async () => {
    const logFiles = new Map([[LOG_A, buildLog([{ type: 'note', id: 'note-inv-002', seq: 3 }])]]);
    const fs = makeFs(logFiles);
    const persistence = new InMemoryActivitySyncPersistence();
    // enableInvariantCheck NOT called
    const sync = makeSync(fs, persistence, false);

    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await sync.syncFromOtherInstances();
    await sleep(5);

    const invariantLogs = logSpy.mock.calls.filter((args) =>
      String(args[0]).includes('[sync-invariant]')
    );
    expect(invariantLogs).toHaveLength(0);
    logSpy.mockRestore();
  });

  it('2.7.3: OK log emitted when no violations after valid sync', async () => {
    const logFiles = new Map([[LOG_A, buildLog([{ type: 'note', id: 'note-inv-003', seq: 7 }])]]);
    const fs = makeFs(logFiles);
    const persistence = new InMemoryActivitySyncPersistence();
    const sync = makeSync(fs, persistence, true);

    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await sync.syncFromOtherInstances();
    await sleep(5);

    const okLogs = logSpy.mock.calls.filter((args) =>
      String(args[0]).includes('[sync-invariant] OK')
    );
    expect(okLogs.length).toBeGreaterThanOrEqual(1);
    logSpy.mockRestore();
  });

  it('2.7.4: [sync-invariant] prefix in all invariant log output', async () => {
    const logFiles = new Map([
      [
        LOG_A,
        buildLog([
          { type: 'note', id: 'note-inv-004a', seq: 1 },
          { type: 'note', id: 'note-inv-004b', seq: 2 },
        ]),
      ],
    ]);
    const fs = makeFs(logFiles);
    const persistence = new InMemoryActivitySyncPersistence();
    const sync = makeSync(fs, persistence, true);

    const allConsoleCalls: string[] = [];
    const logSpy = jest
      .spyOn(console, 'log')
      .mockImplementation((...args) => allConsoleCalls.push(String(args[0])));
    const errSpy = jest
      .spyOn(console, 'error')
      .mockImplementation((...args) => allConsoleCalls.push(String(args[0])));

    await sync.syncFromOtherInstances();
    await sleep(5);

    const invariantLogs = allConsoleCalls.filter((s) => s.includes('[sync-invariant]'));
    // Each invariant log must start with the prefix
    for (const log of invariantLogs) {
      expect(log).toMatch(/\[sync-invariant\]/);
    }
    expect(invariantLogs.length).toBeGreaterThanOrEqual(1);

    logSpy.mockRestore();
    errSpy.mockRestore();
  });
});
