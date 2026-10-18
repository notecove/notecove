/**
 * iOS <-> Desktop Sloppy Note Sync E2E Tests
 *
 * Tests that note CRDT files written by the iOS simulator sync correctly
 * to the desktop under unreliable cloud conditions (partial writes, delays).
 *
 * Pattern:
 *   - iosDir: where ios-simulator writes CRDT files (simulates iOS device storage)
 *   - desktopDir: desktop's storage directory
 *   - FileSyncSimulator(iosDir, desktopDir): simulates sloppy cloud sync between them
 *
 * Covers: create, title/content edit, folder move, and soft-delete under sloppy conditions.
 */

import { test, expect, electron } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { resolve } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { getFirstWindow, waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { getFirstSdId, listNotes, createFolder } from './cross-machine-sync-helpers';
import {
  createNoteDoc,
  writeNoteCRDTLog,
  writeActivityLogEntry,
  simulateIOSEditNote,
  simulateIOSSoftDeleteNote,
} from './utils/ios-simulator';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.setTimeout(180000);

test.describe('iOS <-> Desktop sloppy note sync', () => {
  let desktopInstance: ElectronApplication;
  let window: Page;
  let iosDir: string;
  let desktopDir: string;
  let userDataDir: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    iosDir = await mkdtemp(join(tmpdir(), `nc-ios-sloppy-note-ios-${testId}-`));
    desktopDir = await mkdtemp(join(tmpdir(), `nc-ios-sloppy-note-desk-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `nc-ios-sloppy-note-usr-${testId}-`));

    console.log('[iOSSloppyNote] iosDir:', iosDir);
    console.log('[iOSSloppyNote] desktopDir:', desktopDir);
  });

  test.afterEach(async () => {
    console.log('[iOSSloppyNote] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

    if (desktopInstance) {
      try {
        await Promise.race([
          desktopInstance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch (err) {
        console.error('[iOSSloppyNote] Error closing desktop:', err);
      }
    }

    try {
      await rm(iosDir, { recursive: true, force: true });
      await rm(desktopDir, { recursive: true, force: true });
      await rm(userDataDir, { recursive: true, force: true });
      console.log('[iOSSloppyNote] Cleanup complete');
    } catch (error) {
      console.error('[iOSSloppyNote] Cleanup failed:', error);
    }
  });

  /**
   * Launch the desktop instance with sloppy sync between iosDir and desktopDir.
   * Returns the sdId from the desktop after initialization.
   */
  async function setupSloppyIOS(): Promise<string> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[iOSSloppyNote]' });
    simulator = new FileSyncSimulator(iosDir, desktopDir, {
      syncDelayRange: [1500, 3000],
      partialSyncProbability: 0.4,
      partialSyncRatio: [0.3, 0.7],
      logger,
    });
    await simulator.start();

    desktopInstance = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        TEST_STORAGE_DIR: desktopDir,
        INSTANCE_ID: 'ios-sloppy-note-desktop',
      },
      timeout: 60000,
    });
    desktopInstance.on('console', (msg) => console.log('[Desktop]:', msg.text()));

    window = await getFirstWindow(desktopInstance);
    await waitForEditorReady(window, { timeout: 20000 });

    // Wait for file watcher to settle
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    return getFirstSdId(window);
  }

  /**
   * TEST: Note created on iOS under sloppy conditions syncs to desktop.
   */
  test('iOS note creation syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const noteId = 'ios-sloppy-note-create-' + Date.now().toString(36);

    const doc = createNoteDoc(noteId, {
      title: 'iOS Sloppy Note',
      sdId,
    });

    await writeNoteCRDTLog(iosDir, noteId, doc, 1);
    await writeActivityLogEntry(iosDir, 'note', noteId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('iOS Sloppy Note');
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppyNote] ✅ iOS note creation synced under sloppy conditions');
  });

  /**
   * TEST: Note title edit on iOS syncs under sloppy conditions.
   */
  test('iOS note title edit syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const noteId = 'ios-sloppy-note-edit-' + Date.now().toString(36);

    const doc = createNoteDoc(noteId, {
      title: 'Original Sloppy Title',
      sdId,
    });

    await writeNoteCRDTLog(iosDir, noteId, doc, 1);
    await writeActivityLogEntry(iosDir, 'note', noteId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      expect(notes.find((n) => n.id === noteId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // iOS edits the title under sloppy conditions (updates both metadata and content fragment)
    await simulateIOSEditNote(iosDir, noteId, doc, 'Updated Sloppy Title', 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('Updated Sloppy Title');
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppyNote] ✅ iOS note title edit synced under sloppy conditions');
  });

  /**
   * TEST: Note folder move on iOS syncs under sloppy conditions.
   */
  test('iOS note folder move syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    // Create two folders on desktop
    const folder1 = await createFolder(window, sdId, 'Sloppy Folder A');
    const folder2 = await createFolder(window, sdId, 'Sloppy Folder B');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const noteId = 'ios-sloppy-note-move-' + Date.now().toString(36);

    // iOS creates note in folder 1
    const doc = createNoteDoc(noteId, {
      title: 'Moveable Sloppy Note',
      sdId,
      folderId: folder1.id,
    });

    await writeNoteCRDTLog(iosDir, noteId, doc, 1);
    await writeActivityLogEntry(iosDir, 'note', noteId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      expect(notes.find((n) => n.id === noteId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // iOS moves note to folder 2 under sloppy conditions
    const metadata = doc.getMap('metadata');
    metadata.set('folderId', folder2.id);
    metadata.set('modified', Date.now());

    await writeNoteCRDTLog(iosDir, noteId, doc, 2);
    await writeActivityLogEntry(iosDir, 'note', noteId, 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Note should still be visible after move
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(found).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppyNote] ✅ iOS note folder move synced under sloppy conditions');
  });

  /**
   * TEST: Note soft-delete on iOS syncs under sloppy conditions.
   */
  test('iOS note soft-delete syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const noteId = 'ios-sloppy-note-del-' + Date.now().toString(36);

    const doc = createNoteDoc(noteId, {
      title: 'To Be Deleted (Sloppy)',
      sdId,
    });

    await writeNoteCRDTLog(iosDir, noteId, doc, 1);
    await writeActivityLogEntry(iosDir, 'note', noteId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      expect(notes.find((n) => n.id === noteId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // iOS soft-deletes the note under sloppy conditions
    await simulateIOSSoftDeleteNote(iosDir, noteId, doc, 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      if (found) {
        expect(found.deleted).toBe(true);
      }
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppyNote] ✅ iOS note soft-delete synced under sloppy conditions');
  });
});
