/**
 * Post-conversion SD cleanup (GH #59, "delete the old copy") under conditions that stress the
 * caught-up gate in sd-caught-up.ts / sd-pending-deletion-service.ts:
 *
 * 1. Multi-instance: a second profile is still actively attached to the OLD (soon to be deleted)
 *    SD directory at the moment instance 1 backs up and physically removes it.
 * 2. Sloppy sync: the NEW (post-conversion) SD is mirrored to a second "machine" copy via
 *    FileSyncSimulator with injected delay, so that right after conversion the new SD is not yet
 *    caught up (pendingCount > 0). sd:deletePendingSdNow must refuse while that holds, then
 *    succeed once the simulator catches the new SD up.
 *
 * See ADR/testing/multi-instance.md and ADR/testing/sloppy-sync.md.
 */

import { test, expect, type Page } from './fixtures';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import {
  attachEncryptedSdWhenSynced,
  createNoteWithContent,
  inspectSdPath,
} from './utils/encrypted-sd-helpers';

const uniqueName = (base: string): string => `${base}-${Date.now().toString(36)}`;

interface SdSyncEntry {
  sdId: string;
  pendingCount: number;
  initialSyncComplete: boolean;
}

async function getSdSyncEntry(window: Page, sdId: string): Promise<SdSyncEntry | null> {
  const status = await window.evaluate(() => window.electronAPI.sync.getStatus());
  return status.perSd.find((s) => s.sdId === sdId) ?? null;
}

async function waitForCaughtUp(window: Page, sdId: string, timeout = 30000): Promise<void> {
  await expect
    .poll(
      async () => {
        const entry = await getSdSyncEntry(window, sdId);
        return entry !== null && entry.initialSyncComplete && entry.pendingCount === 0;
      },
      { timeout }
    )
    .toBe(true);
}

test.describe('post-conversion SD deletion - multi-instance', () => {
  let oldSdPath: string;
  let encParent: string;
  let backupDestination: string;
  let otherSdParent: string;

  test.beforeEach(() => {
    const id = Date.now().toString();
    oldSdPath = mkdtempSync(join(tmpdir(), `notecove-delmi-old-${id}-`));
    encParent = mkdtempSync(join(tmpdir(), `notecove-delmi-enc-${id}-`));
    backupDestination = mkdtempSync(join(tmpdir(), `notecove-delmi-backup-${id}-`));
    otherSdParent = mkdtempSync(join(tmpdir(), `notecove-delmi-other-${id}-`));
  });

  test.afterEach(() => {
    rmSync(oldSdPath, { recursive: true, force: true });
    rmSync(encParent, { recursive: true, force: true });
    rmSync(backupDestination, { recursive: true, force: true });
    rmSync(otherSdParent, { recursive: true, force: true });
  });

  test('instance 2 still attached to the old SD survives its on-disk deletion by instance 1 (CLAU-eck)', async ({
    launchInstance,
  }) => {
    // Both instances attach the same plaintext SD at startup (deterministic SD id from path hash).
    const name1 = uniqueName('delmi-1');
    const inst1 = await launchInstance({ name: name1, storageDir: oldSdPath });
    const name2 = uniqueName('delmi-2');
    const inst2 = await launchInstance({ name: name2, storageDir: oldSdPath });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const sdId = (await inst1.window.evaluate(() => window.electronAPI.sd.list()))[0]?.id;
    if (!sdId) throw new Error('instance 1 has no SD');
    expect((await inst2.window.evaluate(() => window.electronAPI.sd.list()))[0]?.id).toBe(sdId);

    // Instance 1 encrypts the shared SD to a new location and immediately deletes the old copy.
    const encPath = join(encParent, 'Sealed');
    const { newSdId } = await inst1.window.evaluate((o) => window.electronAPI.sd.encrypt(o), {
      sdId,
      targetPath: encPath,
      name: 'Sealed',
      passphrase: 'e2e multi-instance delete',
    });

    // No other instance ever touches newSdId, so it catches up to itself quickly.
    await waitForCaughtUp(inst1.window, newSdId, 30000);

    const result = await inst1.window.evaluate(
      (o) => window.electronAPI.sd.deletePendingSdNow(o.sdId, o.backupDestination),
      { sdId, backupDestination }
    );
    expect(result.status).toBe('deleted');
    expect(existsSync(oldSdPath)).toBe(false);
    expect(readdirSync(backupDestination).length).toBeGreaterThan(0);

    // Instance 2 is still pointed at oldSdPath, which instance 1 just backed up and removed from
    // disk out from under it. Touch the SD from instance 2 and confirm the app degrades gracefully
    // instead of crashing or hanging.
    const touch = await inst2.window.evaluate(async (sdId) => {
      try {
        const id = await window.electronAPI.note.create(sdId, null, '');
        return { ok: true as const, id };
      } catch (err) {
        return { ok: false as const, error: String(err) };
      }
    }, sdId);
    console.log('[DelMultiInstance] Instance 2 touch of deleted old SD:', JSON.stringify(touch));
    if (!touch.ok) {
      expect(touch.error.length).toBeGreaterThan(0);
    }

    // The app stays responsive: a benign IPC round-trip still resolves.
    await expect(inst2.window.evaluate(() => window.electronAPI.sd.list())).resolves.toBeTruthy();

    // Instance 2's other, unrelated storage still works fine.
    const otherSdId = await inst2.window.evaluate(
      (o) => window.electronAPI.sd.createNew(o.name, o.parentPath),
      { name: 'Unrelated', parentPath: otherSdParent }
    );
    const otherNoteId = await inst2.window.evaluate(
      (sdId) => window.electronAPI.note.create(sdId, null, ''),
      otherSdId
    );
    const otherNotes = await inst2.window.evaluate(
      (sdId) => window.electronAPI.note.list(sdId),
      otherSdId
    );
    expect(otherNotes.some((n: { id: string }) => n.id === otherNoteId)).toBe(true);
  });
});

test.describe('post-conversion SD deletion - sloppy sync', () => {
  let parentOld: string;
  let parentA: string;
  let parentB: string;
  let backupDestination: string;
  let simulator: FileSyncSimulator | undefined;

  test.beforeEach(() => {
    const id = Date.now().toString();
    parentOld = mkdtempSync(join(tmpdir(), `notecove-delsloppy-old-${id}-`));
    parentA = mkdtempSync(join(tmpdir(), `notecove-delsloppy-a-${id}-`));
    parentB = mkdtempSync(join(tmpdir(), `notecove-delsloppy-b-${id}-`));
    backupDestination = mkdtempSync(join(tmpdir(), `notecove-delsloppy-backup-${id}-`));
  });

  test.afterEach(async () => {
    await simulator?.stop();
    simulator = undefined;
    rmSync(parentOld, { recursive: true, force: true });
    rmSync(parentA, { recursive: true, force: true });
    rmSync(parentB, { recursive: true, force: true });
    rmSync(backupDestination, { recursive: true, force: true });
  });

  test('deletePendingSdNow is refused until the new SD catches up, then succeeds (CLAU-v1m)', async ({
    launchInstance,
  }) => {
    const PASSPHRASE = 'e2e sloppy delete gate';
    const sdPathA = join(parentA, 'Sealed');
    const sdPathB = join(parentB, 'Sealed');

    // Default delay range: activity logs sync fast (200-500ms), CRDT content slower (500-1500ms),
    // which is exactly the gap the caught-up gate exists to protect against.
    simulator = new FileSyncSimulator(parentA, parentB, {
      syncDelayRange: [3000, 6000],
      partialSyncProbability: 0,
      partialSyncRatio: [0.3, 0.9],
      logger: new SimulatorLogger({ prefix: '[DelSloppy]' }),
    });
    await simulator.start();

    const name1 = uniqueName('delsloppy-1');
    const inst1 = await launchInstance({ name: name1, storageDir: parentOld });
    const name2 = uniqueName('delsloppy-2');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const sdId = (await inst1.window.evaluate(() => window.electronAPI.sd.list()))[0]?.id;
    if (!sdId) throw new Error('instance 1 has no SD');

    // Convert instance 1's plaintext SD to an encrypted SD inside the simulator-mirrored parentA.
    const { newSdId } = await inst1.window.evaluate((o) => window.electronAPI.sd.encrypt(o), {
      sdId,
      targetPath: sdPathA,
      name: 'SealedConversion',
      passphrase: PASSPHRASE,
    });

    // Let the keys/markers cross the (currently whole-copy) link so instance 2 can attach.
    await waitForFileSyncBarrier(simulator);
    await expect
      .poll(async () => (await inspectSdPath(inst2.window, sdPathB)).keysPresent, {
        timeout: 60000,
      })
      .toBe(true);
    const attachedId = await attachEncryptedSdWhenSynced(inst2.window, {
      name: 'SealedConversion',
      path: sdPathB,
      passphrase: PASSPHRASE,
    });
    expect(attachedId).toBe(newSdId);
    await waitForCaughtUp(inst1.window, newSdId, 30000);

    // Retry a handful of rounds: instance 2 writes a note, and we race to observe instance 1's
    // view of newSdId as not-caught-up (activity log arrived, content hasn't) before it resolves.
    let caughtNotCaughtUp = false;
    for (let attempt = 0; attempt < 5 && !caughtNotCaughtUp; attempt++) {
      await createNoteWithContent(name2, newSdId, `sloppy del ${attempt}`, 'racing the gate');
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const entry = await getSdSyncEntry(inst1.window, newSdId);
        if (entry && (!entry.initialSyncComplete || entry.pendingCount > 0)) {
          caughtNotCaughtUp = true;
          console.log(
            `[DelSloppy] Caught not-caught-up on attempt ${attempt}: ` +
              `initialSyncComplete=${entry.initialSyncComplete} pendingCount=${entry.pendingCount}`
          );
          await expect(
            inst1.window.evaluate(
              (o) => window.electronAPI.sd.deletePendingSdNow(o.sdId, o.backupDestination),
              { sdId, backupDestination }
            )
          ).rejects.toThrow(/not yet caught up/i);
          break;
        }
      }
    }
    expect(caughtNotCaughtUp).toBe(true);

    // Let the simulator deliver everything, then the delete should succeed.
    await waitForFileSyncBarrier(simulator);
    await waitForCaughtUp(inst1.window, newSdId, 60000);
    const result = await inst1.window.evaluate(
      (o) => window.electronAPI.sd.deletePendingSdNow(o.sdId, o.backupDestination),
      { sdId, backupDestination }
    );
    expect(result.status).toBe('deleted');
  });
});
