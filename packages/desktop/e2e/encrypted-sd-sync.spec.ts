/**
 * Encrypted storage directories under multi-instance and sloppy-sync conditions.
 *
 * 1. Shared directory: two instances (separate profiles) attach the same encrypted SD and see each
 *    other's edits.
 * 2. Sloppy sync: two "machines" with separate copies of the encrypted SD, mirrored by the
 *    FileSyncSimulator with delays and partial (torn) file writes. Torn frames and keys that have
 *    not arrived yet must resolve once sync completes.
 *
 * After every scenario the on-disk bytes are scanned: nothing outside the plaintext allowlist may
 * be readable, and none of the note text may appear in a file or directory name.
 *
 * See ADR/testing/multi-instance.md and ADR/testing/sloppy-sync.md.
 */

import { test, expect } from './fixtures';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import {
  attachEncryptedSd,
  attachEncryptedSdWhenSynced,
  createEncryptedSd,
  createNoteWithContent,
  expectNoPlaintextOnDisk,
  getLockState,
  inspectSdPath,
  noteTitles,
} from './utils/encrypted-sd-helpers';

const PASSPHRASE = 'e2e correct horse battery staple';
const SD_NAME = 'Vault';

/** Unique, searchable text that must never appear unencrypted on disk */
const uniqueName = (base: string): string => `${base}-${Date.now().toString(36)}`;

const secretTitle = (label: string): string => `Zq${label}${Date.now().toString(36)}Xv`;

test.describe('encrypted SD - shared directory (multi-instance)', () => {
  let parent: string;

  test.beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'notecove-encshared-'));
  });

  test.afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  test('two instances attach the same encrypted SD and see each other edits', async ({
    launchInstance,
  }) => {
    const name1 = uniqueName('enc-shared-1');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-shared-2');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const created = await createEncryptedSd(inst1.window, {
      name: SD_NAME,
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const sdPath = join(parent, SD_NAME);

    const attached = await attachEncryptedSd(inst2.window, {
      name: SD_NAME,
      path: sdPath,
      passphrase: PASSPHRASE,
    });
    expect(attached).toEqual({ status: 'attached', sdId: created.sdId });
    expect(await getLockState(inst2.window, created.sdId)).toBe('unlocked');

    const titleA = secretTitle('A');
    const titleB = secretTitle('B');
    await createNoteWithContent(name1, created.sdId, titleA, 'body from instance one');
    await expect
      .poll(() => noteTitles(inst2.window, created.sdId), { timeout: 60000 })
      .toContain(titleA);

    await createNoteWithContent(name2, created.sdId, titleB, 'body from instance two');
    await expect
      .poll(() => noteTitles(inst1.window, created.sdId), { timeout: 60000 })
      .toContain(titleB);

    await expectNoPlaintextOnDisk([sdPath], [titleA, titleB, 'body from instance'], {
      requireComplete: true,
    });
  });

  test('a wrong passphrase attaches nothing and leaves the SD usable for the right one', async ({
    launchInstance,
  }) => {
    const name1 = uniqueName('enc-wrongpass-1');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-wrongpass-2');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const created = await createEncryptedSd(inst1.window, {
      name: SD_NAME,
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const sdPath = join(parent, SD_NAME);

    expect(
      await attachEncryptedSd(inst2.window, {
        name: SD_NAME,
        path: sdPath,
        passphrase: 'definitely not the passphrase',
      })
    ).toEqual({ status: 'wrong-secret' });

    expect(
      await attachEncryptedSd(inst2.window, { name: SD_NAME, path: sdPath, passphrase: PASSPHRASE })
    ).toEqual({ status: 'attached', sdId: created.sdId });
  });
});

test.describe('encrypted SD - sloppy sync', () => {
  let parentA: string;
  let parentB: string;
  let simulator: FileSyncSimulator | undefined;

  test.beforeEach(() => {
    const id = Date.now().toString();
    parentA = mkdtempSync(join(tmpdir(), `notecove-encsloppy-a-${id}-`));
    parentB = mkdtempSync(join(tmpdir(), `notecove-encsloppy-b-${id}-`));
  });

  test.afterEach(async () => {
    await simulator?.stop();
    simulator = undefined;
    rmSync(parentA, { recursive: true, force: true });
    rmSync(parentB, { recursive: true, force: true });
  });

  const startSimulator = async (partialSyncProbability: number): Promise<FileSyncSimulator> => {
    simulator = new FileSyncSimulator(parentA, parentB, {
      syncDelayRange: [500, 1000],
      partialSyncProbability,
      partialSyncRatio: [0.3, 0.9],
      logger: new SimulatorLogger({ prefix: '[EncSloppy]' }),
    });
    await simulator.start();
    return simulator;
  };

  test('edits flow both ways and torn files heal; disk stays ciphertext', async ({
    launchInstance,
  }) => {
    const sim = await startSimulator(0);
    const sdPathA = join(parentA, SD_NAME);
    const sdPathB = join(parentB, SD_NAME);

    const name1 = uniqueName('enc-sloppy-1');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-sloppy-2');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const created = await createEncryptedSd(inst1.window, {
      name: SD_NAME,
      parentPath: parentA,
      passphrase: PASSPHRASE,
    });

    // Keys and SD markers never change again, so they must cross the link whole: partial copies
    // are echoed back and would cut the originals short. Torn writes start once the SD is attached.
    await waitForFileSyncBarrier(sim);
    const titleA = secretTitle('A');
    await createNoteWithContent(name1, created.sdId, titleA, 'written on machine one');
    await waitForFileSyncBarrier(sim);

    // The keys and SD markers have crossed the (partial-write-prone) link
    await expect
      .poll(async () => (await inspectSdPath(inst2.window, sdPathB)).keysPresent, {
        timeout: 60000,
      })
      .toBe(true);

    const attachedId = await attachEncryptedSdWhenSynced(inst2.window, {
      name: SD_NAME,
      path: sdPathB,
      passphrase: PASSPHRASE,
    });
    expect(attachedId).toBe(created.sdId);

    await expect
      .poll(() => noteTitles(inst2.window, created.sdId), { timeout: 90000 })
      .toContain(titleA);

    sim.setPartialSyncProbability(0.5);

    // And back the other way, with more writes in flight than the link can deliver in one go
    const titles = [secretTitle('B1'), secretTitle('B2'), secretTitle('B3')];
    for (const t of titles) {
      await createNoteWithContent(name2, created.sdId, t, 'written on machine two');
    }
    await waitForFileSyncBarrier(sim);
    for (const t of titles) {
      await expect
        .poll(() => noteTitles(inst1.window, created.sdId), { timeout: 90000 })
        .toContain(t);
    }

    sim.setPartialSyncProbability(0);
    await waitForFileSyncBarrier(sim);
    await expectNoPlaintextOnDisk([sdPathA, sdPathB], [titleA, ...titles, 'written on machine']);
  });

  test('attaching before the keys arrive reports not-synced, then succeeds after sync', async ({
    launchInstance,
  }) => {
    const sdPathA = join(parentA, SD_NAME);
    const sdPathB = join(parentB, SD_NAME);

    const name1 = uniqueName('enc-notsynced-1');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-notsynced-2');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    // No simulator yet: create the SD, then hand machine two only the plaintext markers
    const created = await createEncryptedSd(inst1.window, {
      name: SD_NAME,
      parentPath: parentA,
      passphrase: PASSPHRASE,
    });
    mkdirSync(sdPathB, { recursive: true });
    copyFileSync(join(sdPathA, 'SD_ID'), join(sdPathB, 'SD_ID'));
    copyFileSync(join(sdPathA, 'SD_VERSION'), join(sdPathB, 'SD_VERSION'));

    const early = await attachEncryptedSd(inst2.window, {
      name: SD_NAME,
      path: sdPathB,
      passphrase: PASSPHRASE,
    });
    expect(early.status).toBe('not-synced');
    expect((await inspectSdPath(inst2.window, sdPathB)).keysPresent).toBe(false);

    const sim = await startSimulator(0);
    await createNoteWithContent(name1, created.sdId, secretTitle('K'), 'late arrival');
    await waitForFileSyncBarrier(sim);

    await attachEncryptedSdWhenSynced(inst2.window, {
      name: SD_NAME,
      path: sdPathB,
      passphrase: PASSPHRASE,
    });

    await waitForFileSyncBarrier(sim);
    await expectNoPlaintextOnDisk([sdPathA, sdPathB], ['late arrival']);
  });
});
