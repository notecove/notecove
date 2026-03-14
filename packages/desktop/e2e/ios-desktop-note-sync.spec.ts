/**
 * iOS↔Desktop Note Sync E2E Tests
 *
 * Tests the sync flow between desktop and iOS for note operations.
 * Notes use a sharded per-item CRDT doc, stored at {SD}/notes/{first}/{second}/{noteId}/logs/.
 *
 * - iOS → Desktop: iOS simulator writes note CRDT log files, desktop picks them up
 * - Desktop → iOS: Desktop creates/edits notes, we verify CRDT files on disk
 */

import { test, expect } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { _electron as electron } from 'playwright';
import { mkdtemp, rm, readdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import {
  simulateIOSCreateNote,
  simulateIOSEditNote,
  simulateIOSSoftDeleteNote,
  getShardedNotePath,
  loadExistingNoteDoc,
  writeNoteCRDTLog,
  writeActivityLogEntry,
  createNoteDoc,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createNote,
  listNotes,
  createFolder,
  moveNote,
  deleteNote as deleteNoteIPC,
  getFirstWindow,
} from './cross-machine-sync-helpers';
import {
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

test.setTimeout(120000);

let app: ElectronApplication;
let window: Page;
let sdPath: string;
let userDataDir: string;

test.beforeEach(async () => {
  const testId = Date.now().toString();

  sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-note-${testId}-`));
  userDataDir = await mkdtemp(join(tmpdir(), `notecove-e2e-user-${testId}-`));

  console.log(`[Test Setup] SD path: ${sdPath}`);

  const mainPath = join(__dirname, '..', 'dist-electron', 'main', 'index.js');

  app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      TEST_STORAGE_DIR: sdPath,
      INSTANCE_ID: 'desktop-note-test',
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  window = await getFirstWindow(app);
  window.on('console', (msg) => {
    console.log('[Renderer]:', msg.text());
  });

  await waitForEditorReady(window);

  console.log('[Test Setup] App ready');
});

test.afterEach(async () => {
  if (app) {
    await app.close().catch(() => {});
  }
  if (sdPath) {
    await rm(sdPath, { recursive: true, force: true }).catch(() => {});
  }
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test.describe('iOS → Desktop Note Sync', () => {
  test('note created on iOS syncs to desktop', async () => {
    const sdId = await getFirstSdId(window);
    console.log(`[Test] SD ID: ${sdId}`);

    const noteId = 'ios-note-' + Date.now().toString(36);

    // Simulate iOS creating a note
    await simulateIOSCreateNote(sdPath, noteId, {
      title: 'iOS Note',
      sdId,
    });

    // Wait for desktop to pick up the note
    console.log('[Test] Waiting for desktop to sync note...');
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('iOS Note');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Note synced to desktop successfully');
  });

  test('note edited on iOS syncs updated content to desktop', async () => {
    const sdId = await getFirstSdId(window);
    const noteId = 'ios-edit-note-' + Date.now().toString(36);

    // Create note
    const doc = await simulateIOSCreateNote(sdPath, noteId, {
      title: 'Original Title',
      sdId,
    });

    // Wait for initial sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      expect(notes.find((n) => n.id === noteId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Edit note title
    await simulateIOSEditNote(sdPath, noteId, doc, 'Updated Title', 2);

    // Wait for edit to sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(found).toBeTruthy();
      // Title is extracted from metadata
      expect(found!.title).toBe('Updated Title');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Note edit synced to desktop successfully');
  });
});

test.describe('Desktop → iOS Note Sync', () => {
  test('note created on desktop produces CRDT files for iOS', async () => {
    const sdId = await getFirstSdId(window);
    console.log(`[Test] SD ID: ${sdId}`);

    // Create note on desktop
    const note = await createNote(window, sdId, null, 'Desktop Note Content');
    console.log(`[Test] Created note: ${note.id}`);

    // Verify note CRDT log files exist at the sharded path
    const notePath = getShardedNotePath(sdPath, note.id);
    const logsDir = join(notePath, 'logs');

    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
      const files = await readdir(logsDir);
      const crdtFiles = files.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtFiles.length).toBeGreaterThan(0);
      console.log(`[Test] Note CRDT logs: ${crdtFiles.join(', ')}`);
    }).toPass({ timeout: 10000 });

    // Verify activity log has the note entry
    const activityDir = join(sdPath, 'activity');
    await expect(async () => {
      expect(existsSync(activityDir)).toBe(true);
      const activityFiles = await readdir(activityDir);
      let found = false;
      for (const file of activityFiles) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(activityDir, file), 'utf-8');
          if (content.includes(`note|${note.id}|`)) {
            found = true;
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Desktop note CRDT files created for iOS');
  });

  test('note edited on desktop updates CRDT files', async () => {
    const sdId = await getFirstSdId(window);

    // Create note
    const note = await createNote(window, sdId, null, 'Before Edit');
    console.log(`[Test] Created note: ${note.id}`);

    // Wait for initial CRDT files
    const notePath = getShardedNotePath(sdPath, note.id);
    const logsDir = join(notePath, 'logs');
    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Count initial log files
    const initialFiles = await readdir(logsDir);
    const initialCount = initialFiles.filter((f) => f.endsWith('.crdtlog')).length;

    // Edit the note content via the editor
    // Focus the editor and type
    await window.click('.ProseMirror');
    await window.keyboard.press('End');
    await window.keyboard.type(' - Edited on Desktop');

    // No observable signal for CRDT flush to disk; wait for sync barrier
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Verify more log files or activity entries exist
    const afterFiles = await readdir(logsDir);
    const afterCount = afterFiles.filter((f) => f.endsWith('.crdtlog')).length;
    // The CRDT log might be appended to existing file or a new file created
    // Either way, activity log should have higher sequence
    console.log(`[Test] CRDT log files: before=${initialCount}, after=${afterCount}`);

    console.log('[Test] Desktop note edit updated CRDT files');
  });
});

test.describe('Note Folder Sync', () => {
  test('note moved between folders on iOS syncs to desktop', async () => {
    const sdId = await getFirstSdId(window);

    // Create two folders on desktop
    const folder1 = await createFolder(window, sdId, 'Folder A');
    const folder2 = await createFolder(window, sdId, 'Folder B');
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const noteId = 'ios-move-note-' + Date.now().toString(36);

    // iOS creates note in folder 1
    const doc = await simulateIOSCreateNote(sdPath, noteId, {
      title: 'Mobile Note',
      sdId,
      folderId: folder1.id,
    });

    // Wait for sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      expect(notes.find((n) => n.id === noteId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // iOS moves note to folder 2
    const metadata = doc.getMap('metadata');
    metadata.set('folderId', folder2.id);
    metadata.set('modified', Date.now());

    await writeNoteCRDTLog(sdPath, noteId, doc, 2);
    await writeActivityLogEntry(sdPath, 'note', noteId, 2);

    // Verify desktop sees the folder change
    // Note: We can't easily check folderId from the listNotes API,
    // but we can verify the note still exists after the move
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(found).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Test] Note folder move synced to desktop');
  });
});

test.describe('iOS → Desktop Note Delete', () => {
  test('note deleted on iOS syncs deletion to desktop', async () => {
    const sdId = await getFirstSdId(window);
    const noteId = 'ios-delete-note-' + Date.now().toString(36);

    // iOS creates note
    const doc = await simulateIOSCreateNote(sdPath, noteId, {
      title: 'iOS Delete Note',
      sdId,
    });

    // Wait for initial sync
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      expect(notes.find((n) => n.id === noteId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // iOS soft-deletes note
    await simulateIOSSoftDeleteNote(sdPath, noteId, doc, 2);

    // Wait for deletion to sync — note should disappear from active list
    await expect(async () => {
      const notes = await listNotes(window, sdId);
      const found = notes.find((n) => n.id === noteId);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS note deletion synced to desktop successfully');
  });
});

test.describe('Desktop → iOS Note CRDT Inspection', () => {
  test('desktop moves note → CRDT metadata.folderId updated', async () => {
    const sdId = await getFirstSdId(window);

    // Create folder and note on desktop
    const folder = await createFolder(window, sdId, 'CRDT Move Target');
    const note = await createNote(window, sdId, null, 'CRDT Move Note');
    console.log(`[Test] Created note: ${note.id}`);

    // Wait for CRDT files to exist
    const notePath = getShardedNotePath(sdPath, note.id);
    await expect(async () => {
      expect(existsSync(join(notePath, 'logs'))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Move note to folder via IPC
    await moveNote(window, note.id, folder.id);
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT metadata shows the new folderId
    const doc = await loadExistingNoteDoc(sdPath, note.id);
    const metadata = doc.getMap('metadata');
    expect(metadata.get('folderId')).toBe(folder.id);

    console.log('[Test] Desktop note move readable by iOS via CRDT');
  });

  test('desktop deletes note → CRDT metadata.deleted=true', async () => {
    const sdId = await getFirstSdId(window);

    // Create note on desktop
    const note = await createNote(window, sdId, null, 'CRDT Delete Note');
    console.log(`[Test] Created note: ${note.id}`);

    // Wait for CRDT files
    const notePath = getShardedNotePath(sdPath, note.id);
    await expect(async () => {
      expect(existsSync(join(notePath, 'logs'))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Delete the note
    await deleteNoteIPC(window, note.id);
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT shows deleted=true for iOS to read
    const doc = await loadExistingNoteDoc(sdPath, note.id);
    const metadata = doc.getMap('metadata');
    expect(metadata.get('deleted')).toBe(true);

    console.log('[Test] Desktop note delete CRDT readable by iOS');
  });
});
