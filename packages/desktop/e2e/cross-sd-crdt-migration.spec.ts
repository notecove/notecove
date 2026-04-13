/**
 * E2E Tests: Cross-SD CRDT Migration — Ordering Safety & Link Rewriting
 *
 * Phase 6 of the cross-SD CRDT migration feature (CLAU-w9n).
 *
 * Verifies the 4-step migration protocol's safety properties:
 *   1. Copy CRDT files to target SD under new ID (Y)
 *   2. Update Y's metadata + flush activity log
 *   3. Write X→Y mapping file in source SD (BEFORE tombstone — reduces race window)
 *   4. Write tombstone for X in source SD (soft delete)
 *
 * Tests:
 *   A. Single-instance: basic migration — Y exists in target, X soft-deleted in source,
 *      mapping file written correctly
 *   B. Multi-instance observation: Instance B (target SD only) sees Y after sync
 *   C. Sloppy sync ordering: tombstone and CRDT files arrive out of order — no data loss
 *   D. Wikilink rewriting: [[X_id|...]] links in other notes rewritten to [[Y_id|...]]
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import {
  waitForEditorReady,
  SD_INIT_SETTLE,
  DEBOUNCE_SAVE_PERIOD,
  installGracePeriodTracker,
  waitForGracePeriodEnded,
} from './utils/e2e-wait-helpers';

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Get an SD's filesystem path from the running app. */
async function getSdPath(page: Page, sdId: string): Promise<string> {
  return page.evaluate(async (id) => {
    const sds = await window.electronAPI.sd.list();
    const sd = sds.find((s) => s.id === id);
    if (!sd) throw new Error(`SD not found: ${id}`);
    return sd.path;
  }, sdId);
}

/** Add a second SD to the running instance programmatically. */
async function addSd(page: Page, name: string, path: string): Promise<string> {
  const sdId = await page.evaluate(
    async ({ name, path }) => window.electronAPI.sd.create(name, path),
    { name, path }
  );
  await page.waitForTimeout(SD_INIT_SETTLE);
  return sdId;
}

/** Create a note in the given SD and return its ID. */
async function createNote(page: Page, sdId: string, title: string): Promise<string> {
  const noteId = await page.evaluate(
    async ({ sdId, title }) => {
      const id = await window.electronAPI.note.create(sdId, null, title);
      // initialContent param is not yet implemented — set title explicitly so
      // tests that look up notes by title work correctly
      await window.electronAPI.note.updateTitle(id, title);
      return id;
    },
    { sdId, title }
  );
  // Allow CRDT to flush to disk
  await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
  return noteId;
}

/** Trigger cross-SD note migration. Returns the new note ID (Y). */
async function migrateNote(
  page: Page,
  noteId: string,
  targetFolderId: string | null,
  targetSdId: string
): Promise<void> {
  await page.evaluate(
    async ({ noteId, targetFolderId, targetSdId }) => {
      await window.electronAPI.note.move(noteId, targetFolderId, targetSdId);
    },
    { noteId, targetFolderId, targetSdId }
  );
  // Allow migration to complete
  await page.waitForTimeout(1000);
}

/** Get active (non-deleted) notes in an SD via note:list. */
async function getActiveNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; folderId: string | null }[]> {
  return page.evaluate(async (id) => {
    return window.electronAPI.note.list(id, 'all-notes');
  }, sdId);
}

/** Get deleted notes in an SD via note:list with recently-deleted folder. */
async function getDeletedNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; folderId: string | null }[]> {
  return page.evaluate(async (id) => {
    return window.electronAPI.note.list(id, 'recently-deleted');
  }, sdId);
}

/**
 * Get the sharded notes path (mirrors getShardedPath from @notecove/shared).
 * Format: {sdPath}/notes/{first}/{second}/{noteId}
 */
function getShardedNotePath(sdPath: string, noteId: string): string {
  const first = noteId.charAt(0).toLowerCase();
  const second = noteId.charAt(1).toLowerCase();
  return join(sdPath, 'notes', first, second, noteId);
}

/** Check if the mapping file exists for a migrated note. */
function mappingFileExists(sdPath: string, noteId: string): boolean {
  return existsSync(join(sdPath, 'moved', 'notes', noteId));
}

/** Read the mapping file content. */
function readMappingFile(sdPath: string, noteId: string): string {
  return readFileSync(join(sdPath, 'moved', 'notes', noteId), 'utf8');
}

// ─── Test Suite A: Single-Instance Basic Migration ────────────────────────────

test.describe('cross-SD CRDT migration — single instance', () => {
  let sd2Path: string;

  test.beforeEach(() => {
    sd2Path = mkdtempSync(join(tmpdir(), 'notecove-e2e-crdt-sd2-'));
  });

  test.afterEach(() => {
    try {
      rmSync(sd2Path, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('Y exists in target SD, X is soft-deleted in source SD', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });

    const sd2Id = await addSd(page, 'Target SD', sd2Path);
    const noteId = await createNote(page, sd1Id, 'Migration Test Note');

    // Migrate note from SD1 → SD2
    await migrateNote(page, noteId, null, sd2Id);

    // X should be soft-deleted in SD1
    const deletedInSd1 = await getDeletedNotes(page, sd1Id);
    const deletedX = deletedInSd1.find((n) => n.id === noteId);
    expect(deletedX).toBeDefined();

    // Y should be active in SD2 with the same title
    const activeInSd2 = await getActiveNotes(page, sd2Id);
    expect(activeInSd2).toHaveLength(1);
    expect(activeInSd2[0]!.title).toBe('Migration Test Note');

    // Y has a different ID from X
    const newNoteId = activeInSd2[0]!.id;
    expect(newNoteId).not.toBe(noteId);
  });

  test('mapping file written: source/moved/notes/{X} → "{sd2Id}:{Y}"', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });
    const sd1Path = await getSdPath(page, sd1Id);
    const sd2Id = await addSd(page, 'Target SD', sd2Path);
    const noteId = await createNote(page, sd1Id, 'Mapping File Test');

    await migrateNote(page, noteId, null, sd2Id);

    // Mapping file must exist in source SD
    expect(mappingFileExists(sd1Path, noteId)).toBe(true);

    // Content must be "{targetSdId}:{newNoteId}"
    const content = readMappingFile(sd1Path, noteId);
    const [mappedSdId, mappedNoteId] = content.split(':');
    expect(mappedSdId).toBe(sd2Id);
    expect(mappedNoteId).toBeTruthy();
    expect(mappedNoteId).not.toBe(noteId); // Y ≠ X
  });

  test('source CRDT files are kept (soft delete, not hard delete)', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });
    const sd1Path = await getSdPath(page, sd1Id);
    const sd2Id = await addSd(page, 'Target SD', sd2Path);
    const noteId = await createNote(page, sd1Id, 'Soft Delete Test');

    await migrateNote(page, noteId, null, sd2Id);

    // Source CRDT files must still exist (soft delete keeps files)
    const sourceCrdtDir = getShardedNotePath(sd1Path, noteId);
    expect(existsSync(sourceCrdtDir)).toBe(true);
  });

  test('Y CRDT files exist in target SD', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });
    const sd2Id = await addSd(page, 'Target SD', sd2Path);
    const noteId = await createNote(page, sd1Id, 'CRDT Files Test');

    await migrateNote(page, noteId, null, sd2Id);

    // Get Y's ID from the active notes list
    const activeInSd2 = await getActiveNotes(page, sd2Id);
    const newNoteId = activeInSd2[0]!.id;

    // Y's CRDT files must exist in target SD
    const targetCrdtDir = getShardedNotePath(sd2Path, newNoteId);
    expect(existsSync(targetCrdtDir)).toBe(true);
  });

  test('migrating to a target folder places Y in that folder', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });
    const sd2Id = await addSd(page, 'Target SD', sd2Path);

    // Create a folder in SD2 — signature: (sdId, parentId, name) -> string (folder ID)
    const folderId = await page.evaluate(
      async ({ sdId }) => {
        return window.electronAPI.folder.create(sdId, null, 'Work');
      },
      { sdId: sd2Id }
    );

    const noteId = await createNote(page, sd1Id, 'Folder Migration Test');
    await migrateNote(page, noteId, folderId, sd2Id);

    const activeInSd2 = await getActiveNotes(page, sd2Id);
    const y = activeInSd2.find((n) => n.title === 'Folder Migration Test');
    expect(y).toBeDefined();
    expect(y!.folderId).toBe(folderId);
  });
});

// ─── Test Suite B: Multi-Instance Observation ────────────────────────────────

test.describe('cross-SD CRDT migration — multi-instance observation', () => {
  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sd1: string;
  let sd2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(() => {
    const testId = Date.now().toString();
    sd1 = mkdtempSync(join(tmpdir(), `notecove-crdtmig-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-crdtmig-sd2-${testId}-`));
  });

  test.afterEach(async () => {
    if (simulator) await simulator.stop();
    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('Instance B (target SD only) sees Y after cross-SD migration by Instance A', async ({
    launchInstance,
  }) => {
    const logger = new SimulatorLogger({ prefix: '[CrdtMigSync]', enabled: true });
    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [500, 1500],
      partialSyncProbability: 0.0,
      logger,
    });
    await simulator.start();

    // Instance A: SD1 (source) + SD2 (target)
    const inst1 = await launchInstance({ name: 'crdt-mig-A', storageDir: sd1 });
    instance1 = inst1.app;
    window1 = inst1.window;
    await waitForEditorReady(window1, { timeout: 20000 });

    // Add SD2 to Instance A
    const sd2Id = await addSd(window1, 'Target SD', sd2);
    const sd1Id = await window1.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds.find((s) => s.name !== 'Target SD')!.id;
    });

    // Initial sync barrier — SD2 dir is now initialized
    await waitForFileSyncBarrier(simulator);

    // Launch Instance B with SD2 only (simulates a machine that only has the target SD).
    // Pass TEST_SD_ID so Instance B uses the same SD ID as Instance A (sd2Id was written
    // to sd2/SD_ID by Instance A's addSd call; the bootstrap test path must match it).
    const inst2 = await launchInstance({
      name: 'crdt-mig-B',
      storageDir: sd2,
      env: { TEST_SD_ID: sd2Id },
    });
    instance2 = inst2.app;
    window2 = inst2.window;
    await waitForEditorReady(window2, { timeout: 20000 });

    // Create note X in SD1 on Instance A, write some content
    const noteId = await createNote(window1, sd1Id, 'Cross-SD Migration Visibility Test');

    // Migrate X from SD1 → SD2 on Instance A (creates Y)
    await migrateNote(window1, noteId, null, sd2Id);

    // Debug: What does Instance A see in SD2 right after migration?
    const notesOnA = await getActiveNotes(window1, sd2Id);
    console.log(
      '[TEST DEBUG A] Instance A SD2 active notes after migration:',
      JSON.stringify(notesOnA)
    );

    // Wait for FileSyncSimulator to propagate SD2 changes to Instance B's copy
    await waitForFileSyncBarrier(simulator);

    // Instance B should see Y in SD2 (eventually, via activity sync)
    await expect(async () => {
      const notes = await getActiveNotes(window2, sd2Id);
      console.log('[TEST DEBUG B] Instance B active notes:', JSON.stringify(notes));
      expect(notes.some((n) => n.title === 'Cross-SD Migration Visibility Test')).toBe(true);
    }).toPass({ intervals: [1000, 2000, 3000], timeout: 30000 });

    // Y seen by Instance B must have a different ID than X
    const notesOnB = await getActiveNotes(window2, sd2Id);
    const yOnB = notesOnB.find((n) => n.title === 'Cross-SD Migration Visibility Test');
    expect(yOnB!.id).not.toBe(noteId);
  });
});

// ─── Test Suite C: Sloppy Sync — Ordering Safety ─────────────────────────────

test.describe('cross-SD CRDT migration — sloppy sync ordering safety', () => {
  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sd1: string;
  let sd2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(() => {
    const testId = Date.now().toString();
    sd1 = mkdtempSync(join(tmpdir(), `notecove-crdtslop-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-crdtslop-sd2-${testId}-`));
  });

  test.afterEach(async () => {
    if (simulator) await simulator.stop();
    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('Instance B sees Y with sloppy sync (partial/delayed delivery)', async ({
    launchInstance,
  }) => {
    // High partial-sync probability forces out-of-order delivery between
    // tombstone, CRDT files, activity log, and mapping file.
    //
    // Both instances share the same physical sd2 directory (Instance A writes Y
    // directly into sd2; Instance B reads from the same sd2). The simulator syncs
    // sd1 ↔ sd2 to simulate an unreliable cloud provider, testing that X's tombstone
    // (and CRDT files from sd1) arriving in sd2 do not corrupt B's view of Y.
    //
    // Key safety invariant: Y (migrated note) stays ACTIVE even after X's tombstone
    // arrives in sd2, because X and Y have different IDs — the tombstone only affects X.
    const logger = new SimulatorLogger({ prefix: '[CrdtSloppy]', enabled: true });
    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [200, 1000],
      partialSyncProbability: 0.7, // 70% chance of partial delivery per sync cycle
      partialSyncRatio: [0.3, 0.7], // deliver only 30-70% of files per cycle
      logger,
    });
    await simulator.start();

    // Instance A: SD1 + SD2
    const inst1 = await launchInstance({ name: 'crdt-slop-A', storageDir: sd1 });
    instance1 = inst1.app;
    window1 = inst1.window;
    await waitForEditorReady(window1, { timeout: 20000 });

    const sd2Id = await addSd(window1, 'Target SD', sd2);
    const sd1Id = await window1.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds.find((s) => s.name !== 'Target SD')!.id;
    });

    await waitForFileSyncBarrier(simulator);

    // Instance B: SD2 only — pass TEST_SD_ID so it uses the same SD ID as Instance A
    const inst2 = await launchInstance({
      name: 'crdt-slop-B',
      storageDir: sd2,
      env: { TEST_SD_ID: sd2Id },
    });
    instance2 = inst2.app;
    window2 = inst2.window;
    await waitForEditorReady(window2, { timeout: 20000 });

    // Create note X in SD1 and migrate to SD2
    const noteId = await createNote(window1, sd1Id, 'Sloppy Sync Migration Test');
    await migrateNote(window1, noteId, null, sd2Id);

    // With sloppy sync, eventually all files propagate — wait longer
    await waitForFileSyncBarrier(simulator);
    await waitForFileSyncBarrier(simulator); // extra pass to ensure completion

    // Instance B must see Y eventually — no data loss despite out-of-order delivery.
    // Y's title is set in CRDT metadata by the migration's updateMetadata call.
    await expect(async () => {
      const notes = await getActiveNotes(window2, sd2Id);
      expect(notes.some((n) => n.title === 'Sloppy Sync Migration Test')).toBe(true);
    }).toPass({ intervals: [1000, 2000, 4000], timeout: 45000 });

    // X's tombstone must NOT affect Y — tombstone is for X's ID, Y is a separate entity
    const activeOnB = await getActiveNotes(window2, sd2Id);

    // Y (the migrated note) should be active, not deleted
    const yNote = activeOnB.find((n) => n.title === 'Sloppy Sync Migration Test');
    expect(yNote).toBeDefined();
    expect(yNote!.id).not.toBe(noteId); // Y has a different ID than X

    // Y must remain active even after X's tombstone (with X's ID) may have arrived in sd2
    const deletedOnSd2 = await getDeletedNotes(window2, sd2Id);
    const yIsDeleted = deletedOnSd2.some((n) => n.id === yNote!.id);
    expect(yIsDeleted).toBe(false);
  });
});

// ─── Test Suite D: Wikilink Rewriting ────────────────────────────────────────

test.describe('cross-SD CRDT migration — wikilink rewriting', () => {
  let sd2Path: string;

  test.beforeEach(() => {
    sd2Path = mkdtempSync(join(tmpdir(), 'notecove-e2e-links-sd2-'));
  });

  test.afterEach(() => {
    try {
      rmSync(sd2Path, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('[[X_id|title]] links in other notes are rewritten to [[Y_id|title]] after migration', async ({
    page,
  }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });

    const sd2Id = await addSd(page, 'Target SD', sd2Path);

    // Create the "target" note X that will be migrated
    const targetNoteId = await createNote(page, sd1Id, 'Target Note');

    // Create a "linking" note L that contains [[targetNoteId|Target Note]] in its body
    const linkingNoteId = await page.evaluate(
      async ({ sdId, targetId }) => {
        const id = await window.electronAPI.note.create(sdId, null, 'Linking Note');
        const contentText = `Linking Note\nSee [[${targetId}|Target Note]] for reference.`;
        await window.electronAPI.note.updateTitle(id, 'Linking Note', contentText);
        return id;
      },
      { sdId: sd1Id, targetId: targetNoteId }
    );
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify the link exists in L's contentText before migration
    // Use findByIdPrefix (SELECT *) since note.list excludes content_text for performance
    const linkingBefore = await page.evaluate(async (id) => {
      const results = await window.electronAPI.note.findByIdPrefix(id);
      return results[0];
    }, linkingNoteId);
    expect(linkingBefore?.contentText).toContain(targetNoteId);

    // Migrate note X from SD1 → SD2 (creating Y with a new ID)
    await migrateNote(page, targetNoteId, null, sd2Id);

    // Get Y's new ID
    const activeInSd2 = await getActiveNotes(page, sd2Id);
    const yNote = activeInSd2.find((n) => n.title === 'Target Note');
    expect(yNote).toBeDefined();
    const yNoteId = yNote!.id;
    expect(yNoteId).not.toBe(targetNoteId);

    // Check that L's contentText has been updated: X_id replaced with Y_id
    // Use findByIdPrefix (SELECT *) since note.list excludes content_text for performance
    const linkingAfter = await page.evaluate(async (id) => {
      const results = await window.electronAPI.note.findByIdPrefix(id);
      return results[0];
    }, linkingNoteId);
    expect(linkingAfter).toBeDefined();

    // Old ID should no longer appear in the linking note's content
    expect(linkingAfter!.contentText).not.toContain(targetNoteId);
    // New ID should appear instead
    expect(linkingAfter!.contentText).toContain(yNoteId);
  });

  test('X in recently-deleted has [Moved] title prefix after migration', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });

    const sd2Id = await addSd(page, 'Target SD', sd2Path);
    const noteId = await createNote(page, sd1Id, 'My Important Note');

    await migrateNote(page, noteId, null, sd2Id);

    const deletedInSd1 = await getDeletedNotes(page, sd1Id);
    const deletedX = deletedInSd1.find((n) => n.id === noteId);
    expect(deletedX).toBeDefined();
    expect(deletedX!.title).toBe('[Moved] My Important Note');
  });
});

// ─── Test Suite E: Round-Trip Move with Two Instances ─────────────────────────
//
// Topology:
//   Instance A sees: SD_X (private to A) + SD_Y (shared)
//   Instance B sees: SD_Y (shared) only
//
// SD_Y is the same physical directory for both instances — no sync simulator
// needed. B's file watchers fire on the same filesystem events as A's writes.
//
// Scenario:
//   1. Create note N in SD_Y (both A and B see it)
//   2. Move N from SD_Y → SD_X on A
//      → A: N2 in X All Notes; N1 in Y Recently Deleted with [Moved] prefix
//      → B: N not in Y All Notes; N1 in Y Recently Deleted with [Moved] prefix
//   3. Move N back from SD_X → SD_Y on A
//      → A: N3 in Y All Notes; N2 in X Recently Deleted with [Moved] prefix
//      → B: N3 in Y All Notes
//   4. Final-state invariants (no duplicates, sole entries):
//      → Y All Notes: exactly the one note (N3) on both A and B
//      → Y Recently Deleted: exactly N1 with [Moved] prefix on both A and B
//      → X Recently Deleted: exactly N2 with [Moved] prefix on A

test.describe('cross-SD CRDT migration — round-trip Y→X→Y with two instances', () => {
  let instanceA: ElectronApplication;
  let instanceB: ElectronApplication;
  let windowA: Page;
  let windowB: Page;
  let sdXPath: string;
  let sdYPath: string;

  test.beforeEach(() => {
    const testId = Date.now().toString();
    sdXPath = mkdtempSync(join(tmpdir(), `notecove-rt-sdx-${testId}-`));
    sdYPath = mkdtempSync(join(tmpdir(), `notecove-rt-sdy-${testId}-`));
  });

  test.afterEach(async () => {
    // Instances are cleaned up by the launchInstance fixture; just remove SD dirs.
    try {
      rmSync(sdXPath, { recursive: true, force: true });
      rmSync(sdYPath, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('round-trip move: [Moved] titles correct on both instances, no duplicates', async ({
    launchInstance,
  }) => {
    // ── Launch Instance A (SD_X primary, SD_Y added) ──────────────────────
    // Note: instance names must be >= 10 chars so parseActivityFilename can parse the log
    // filenames (format: {profileId}.{instanceId}.log — both parts require >= 10 chars).
    const instA = await launchInstance({ name: 'roundtrip-A', storageDir: sdXPath });
    instanceA = instA.app;
    windowA = instA.window;
    await waitForEditorReady(windowA, { timeout: 20000 });

    // Add SD_Y to Instance A so it sees both SDs
    const sdYId = await addSd(windowA, 'Shared SD', sdYPath);
    const sdXId = await windowA.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds.find((s) => s.name !== 'Shared SD')!.id;
    });
    // Wait for SD_Y to finish initializing (writes SD_ID file, registers watchers)
    await windowA.waitForTimeout(SD_INIT_SETTLE);

    // ── Launch Instance B (SD_Y only, same SD ID as A assigned) ──────────
    // Pass TEST_SD_ID so B reuses the SD ID written by A — both agree on sdYId.
    const instB = await launchInstance({
      name: 'roundtrip-B',
      storageDir: sdYPath,
      env: { TEST_SD_ID: sdYId },
    });
    instanceB = instB.app;
    windowB = instB.window;
    // Install grace-period tracker BEFORE waiting for editor ready, so we
    // don't miss the IPC event if startup is fast.
    await installGracePeriodTracker(windowB);
    await waitForEditorReady(windowB, { timeout: 20000 });

    // Wait for B's SD_Y watcher to finish its startup grace period before
    // creating the note on A. If we create N1 while B is still in the grace
    // period its file-watcher events are ignored and B never sees N1.
    await waitForGracePeriodEnded(windowB, sdYId, { timeout: 60000 });

    // ── Create note N1 in SD_Y on Instance A ──────────────────────────────
    const noteTitle = 'Round Trip Move Test';
    const n1Id = await createNote(windowA, sdYId, noteTitle);

    // B must import N1 before we migrate (ensures tombstone won't be skipped
    // because N1 isn't in B's DB yet when the deletion sync fires).
    // Note: B gets N1 with title='Untitled' (not noteTitle) because note.updateTitle
    // only updates A's SQL DB — the CRDT has no title. We check by ID, not title.
    await expect(async () => {
      const notes = await getActiveNotes(windowB, sdYId);
      expect(notes.some((n) => n.id === n1Id)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 20000 });

    // ── Move 1: SD_Y → SD_X (on Instance A) ──────────────────────────────
    await migrateNote(windowA, n1Id, null, sdXId);

    // A: N2 must be in X's All Notes under the same title
    const activeInXonA = await getActiveNotes(windowA, sdXId);
    const n2Entry = activeInXonA.find((n) => n.title === noteTitle);
    expect(n2Entry).toBeDefined();
    const n2Id = n2Entry!.id;
    expect(n2Id).not.toBe(n1Id); // new identity in X

    // A: N1 must NOT be in Y's All Notes (moved out)
    const activeInYonAafter1 = await getActiveNotes(windowA, sdYId);
    expect(activeInYonAafter1.every((n) => n.title !== noteTitle)).toBe(true);

    // B: N1 must NOT be in Y's All Notes (tombstone processed)
    // Check by ID: B imported N1 as 'Untitled' (CRDT has no title), so
    // title-based checks would be trivially true before tombstone arrives.
    await expect(async () => {
      const notes = await getActiveNotes(windowB, sdYId);
      expect(notes.every((n) => n.id !== n1Id)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 20000 });

    // A: Y's Recently Deleted must contain N1 with [Moved] prefix
    const deletedInYonAafter1 = await getDeletedNotes(windowA, sdYId);
    const movedN1onA = deletedInYonAafter1.find((n) => n.id === n1Id);
    expect(movedN1onA).toBeDefined();
    expect(movedN1onA!.title).toBe(`[Moved] ${noteTitle}`);

    // B: Y's Recently Deleted must also contain N1 with exact "[Moved] {title}".
    // Fix: migration now writes "[Moved] {title}" to X's CRDT (not just SQL), so
    // all observers get the correct title via the activity log.
    await expect(async () => {
      const deleted = await getDeletedNotes(windowB, sdYId);
      const entry = deleted.find((n) => n.id === n1Id);
      expect(entry).toBeDefined();
      expect(entry!.title).toBe(`[Moved] ${noteTitle}`);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 20000 });

    // ── Move 2: SD_X → SD_Y (on Instance A) ──────────────────────────────
    await migrateNote(windowA, n2Id, null, sdYId);

    // A: N3 must be in Y's All Notes
    const activeInYonAafter2 = await getActiveNotes(windowA, sdYId);
    const n3Entry = activeInYonAafter2.find((n) => n.title === noteTitle);
    expect(n3Entry).toBeDefined();
    const n3Id = n3Entry!.id;
    expect(n3Id).not.toBe(n1Id); // distinct identity
    expect(n3Id).not.toBe(n2Id); // distinct identity

    // A: N2 must NOT be in X's All Notes (moved out)
    const activeInXonAafter2 = await getActiveNotes(windowA, sdXId);
    expect(activeInXonAafter2.every((n) => n.title !== noteTitle)).toBe(true);

    // B: N3 must appear in Y's All Notes
    await expect(async () => {
      const notes = await getActiveNotes(windowB, sdYId);
      expect(notes.some((n) => n.title === noteTitle)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 30000 });

    // ── Final invariants ──────────────────────────────────────────────────

    // Y All Notes: exactly one entry for this note (N3) on both A and B
    const finalActiveYonA = await getActiveNotes(windowA, sdYId);
    const finalActiveMatchA = finalActiveYonA.filter((n) => n.title === noteTitle);
    expect(finalActiveMatchA).toHaveLength(1);
    expect(finalActiveMatchA[0]!.id).toBe(n3Id);

    await expect(async () => {
      const notes = await getActiveNotes(windowB, sdYId);
      const matching = notes.filter((n) => n.title === noteTitle);
      expect(matching).toHaveLength(1);
      expect(matching[0]!.id).toBe(n3Id);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 20000 });

    // Y Recently Deleted: exactly one entry (N1 with [Moved] prefix) on both A and B
    const finalDeletedYonA = await getDeletedNotes(windowA, sdYId);
    const finalDeletedYMatchA = finalDeletedYonA.filter((n) => n.title.includes(noteTitle));
    expect(finalDeletedYMatchA).toHaveLength(1);
    expect(finalDeletedYMatchA[0]!.id).toBe(n1Id);
    expect(finalDeletedYMatchA[0]!.title).toBe(`[Moved] ${noteTitle}`);

    // Fix: CRDT carries exact "[Moved] {title}", so B sees the full correct title.
    await expect(async () => {
      const deleted = await getDeletedNotes(windowB, sdYId);
      const entry = deleted.find((n) => n.id === n1Id);
      expect(entry).toBeDefined();
      expect(entry!.title).toBe(`[Moved] ${noteTitle}`);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 20000 });

    // X Recently Deleted: exactly one entry (N2 with [Moved] prefix) on A
    const finalDeletedXonA = await getDeletedNotes(windowA, sdXId);
    const finalDeletedXMatchA = finalDeletedXonA.filter((n) => n.title.includes(noteTitle));
    expect(finalDeletedXMatchA).toHaveLength(1);
    expect(finalDeletedXMatchA[0]!.id).toBe(n2Id);
    expect(finalDeletedXMatchA[0]!.title).toBe(`[Moved] ${noteTitle}`);
  });
});
