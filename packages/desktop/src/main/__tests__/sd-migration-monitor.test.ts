/**
 * @jest-environment node
 */
import { mkdtemp, rm, writeFile, unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { SdMigrationMonitor, type MigratedSdInfo } from '../sd-migration-monitor';
import {
  getSdFileSystem,
  getSdKeyRegistry,
  resetSdFileSystemForTests,
} from '../storage/sd-file-system';

const marker = (targetSdId: string, direction = 'encrypt'): string =>
  JSON.stringify({ version: 1, targetSdId, direction, at: 1 });

describe('SdMigrationMonitor', () => {
  let dir: string;
  let migrated: MigratedSdInfo[];
  let cleared: string[];
  let monitor: SdMigrationMonitor;

  beforeEach(async () => {
    resetSdFileSystemForTests();
    dir = await mkdtemp(join(tmpdir(), 'nc-mig-'));
    migrated = [];
    cleared = [];
    monitor = new SdMigrationMonitor({
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      listSds: () => [{ id: 'sd1', name: 'Work', path: dir }],
      onMigrated: (info) => migrated.push(info),
      onCleared: (id) => cleared.push(id),
    });
  });
  afterEach(async () => {
    monitor.stop();
    resetSdFileSystemForTests();
    await rm(dir, { recursive: true, force: true });
  });

  it('does nothing while there is no MIGRATED_TO', async () => {
    await monitor.checkOnce();
    expect(migrated).toEqual([]);
    expect(getSdKeyRegistry().isFrozen(join(dir, 'notes'))).toBe(false);
  });

  it('freezes the SD and reports it once when MIGRATED_TO appears', async () => {
    await writeFile(join(dir, 'MIGRATED_TO'), marker('newsd', 'encrypt'));

    await monitor.checkOnce();
    await monitor.checkOnce();

    expect(migrated).toEqual([
      { sdId: 'sd1', name: 'Work', targetSdId: 'newsd', direction: 'encrypt' },
    ]);
    expect(getSdKeyRegistry().isFrozen(join(dir, 'notes'))).toBe(true);
    await expect(getSdFileSystem().writeFile(join(dir, 'x'), new Uint8Array([1]))).rejects.toThrow(
      /read-only/
    );
    expect(monitor.current()).toHaveLength(1);
  });

  it('unfreezes and clears when the marker is removed (migration rolled back)', async () => {
    await writeFile(join(dir, 'MIGRATED_TO'), marker('newsd'));
    await monitor.checkOnce();

    await unlink(join(dir, 'MIGRATED_TO'));
    await monitor.checkOnce();

    expect(cleared).toEqual(['sd1']);
    expect(getSdKeyRegistry().isFrozen(join(dir, 'notes'))).toBe(false);
    expect(monitor.current()).toEqual([]);
  });

  it('ignores a garbled marker rather than freezing on it', async () => {
    await writeFile(join(dir, 'MIGRATED_TO'), 'not json');
    await monitor.checkOnce();
    expect(migrated).toEqual([]);
  });

  it('keeps going when one SD cannot be read', async () => {
    const m = new SdMigrationMonitor({
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      listSds: () => [
        { id: 'gone', name: 'Gone', path: join(dir, 'does', 'not', 'exist') },
        { id: 'sd1', name: 'Work', path: dir },
      ],
      onMigrated: (info) => migrated.push(info),
      onCleared: () => undefined,
    });
    await writeFile(join(dir, 'MIGRATED_TO'), marker('newsd'));
    await m.checkOnce();
    expect(migrated.map((i) => i.sdId)).toEqual(['sd1']);
  });

  it('polls on an interval once started', async () => {
    await writeFile(join(dir, 'MIGRATED_TO'), marker('newsd'));
    monitor.start(20);
    const deadline = Date.now() + 3000;
    while (migrated.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(migrated).toHaveLength(1);
  });
});
