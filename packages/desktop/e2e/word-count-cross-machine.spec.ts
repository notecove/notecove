/**
 * Cross-Machine Word Count E2E Tests
 *
 * Tests that the folder word count in the status bar updates live:
 *   1. When the user is typing in the current note (local update)
 *   2. When another instance's note update syncs in (cross-machine update)
 *
 * Scenario:
 *   - Two instances with separate SDs connected by FileSyncSimulator
 *   - Same folder, two notes (one per instance)
 *   - Both instances enable word count + include subfolders
 *   - Instance 1 types 4 words → folder shows 4 (live, no navigation)
 *   - After sync, Instance 2 types 4 words → folder shows 8 (note1=4 + note2=4)
 *   - Instance 1 sees folder=8 live (no navigation needed)
 */

import { test, expect } from './fixtures';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';
import { getFirstSdId, createFolder, createNoteViaAPI } from './utils/typed-api-helpers';
import { type Page } from '@playwright/test';

/**
 * Enable word count and include-subfolders settings via the Settings UI.
 * Opens Settings → Appearance, enables both toggles, then closes.
 */
async function enableWordCountSettings(window: Page): Promise<void> {
  const isMac = process.platform === 'darwin';

  // Open Settings
  await window.keyboard.press(isMac ? 'Meta+,' : 'Control+,');
  await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });

  // Navigate to Appearance tab
  const appearanceTab = window.locator('button[role="tab"]', { hasText: 'Appearance' });
  await appearanceTab.click();

  // Enable "Show word count"
  const showWordCountToggle = window
    .locator('.MuiFormControlLabel-root', { hasText: 'Show word count in status bar' })
    .locator('.MuiSwitch-input');
  if (!(await showWordCountToggle.isChecked())) {
    await showWordCountToggle.click({ force: true });
    await window.waitForTimeout(200);
  }

  // Enable "Include sub-folders"
  const includeSubfoldersToggle = window
    .locator('.MuiFormControlLabel-root', { hasText: 'Include sub-folders in folder word count' })
    .locator('.MuiSwitch-input');
  if (!(await includeSubfoldersToggle.isChecked())) {
    await includeSubfoldersToggle.click({ force: true });
    await window.waitForTimeout(200);
  }

  // Close Settings
  const closeButton = window.locator('button[aria-label="close"]').first();
  await closeButton.click();
  await expect(window.locator('text=Settings')).not.toBeVisible({ timeout: 3000 });
}

/**
 * Parse the word count display text into note and folder counts.
 * Display format: "N words" or "N words | M in folder"
 */
async function getWordCounts(
  window: Page
): Promise<{ note: number | null; folder: number | null }> {
  const display = window.locator('[data-testid="word-count-display"]');
  const isVisible = await display.isVisible().catch(() => false);
  if (!isVisible) return { note: null, folder: null };

  const text = await display.textContent().catch(() => null);
  if (!text) return { note: null, folder: null };

  const noteMatch = text.match(/(\d+)\s+words?/);
  const folderMatch = text.match(/(\d+)\s+in folder/);

  return {
    note: noteMatch ? parseInt(noteMatch[1], 10) : null,
    folder: folderMatch ? parseInt(folderMatch[1], 10) : null,
  };
}

test.describe('word count cross-machine live updates', () => {
  let sd1: string;
  let sd2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sd1 = await mkdtemp(join(tmpdir(), `notecove-wc-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-wc-sd2-${testId}-`));

    console.log('[WCCrossMachine] SD1:', sd1);
    console.log('[WCCrossMachine] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    if (simulator) {
      await simulator.stop();
    }
    await Promise.allSettled([
      rm(sd1, { recursive: true, force: true }),
      rm(sd2, { recursive: true, force: true }),
    ]);
  });

  test(
    'folder word count updates live when typing, and when remote instance edits a note in same folder',
    async ({ launchInstance }) => {
      // === Setup FileSyncSimulator ===
      const logger = new SimulatorLogger({ prefix: '[WCCrossMachine]' });
      simulator = new FileSyncSimulator(sd1, sd2, {
        syncDelayRange: [500, 1000],
        partialSyncProbability: 0.0,
        logger,
      });
      await simulator.start();

      // === Launch Instance 1 ===
      console.log('[WCCrossMachine] Launching Instance 1...');
      const inst1 = await launchInstance({ name: 'wc-instance-01', storageDir: sd1 });
      await waitForEditorReady(inst1.window, { timeout: 20000 });
      console.log('[WCCrossMachine] Instance 1 ready');

      // Sync initial state (welcome note, SD metadata) to sd2
      await waitForFileSyncBarrier(simulator);

      // === Launch Instance 2 ===
      console.log('[WCCrossMachine] Launching Instance 2...');
      const inst2 = await launchInstance({ name: 'wc-instance-02', storageDir: sd2 });
      await waitForEditorReady(inst2.window, { timeout: 20000 });
      console.log('[WCCrossMachine] Instance 2 ready');

      // === Create shared folder and notes via Instance 1 ===
      const sdId = await getFirstSdId(inst1.window);
      const folder = await createFolder(inst1.window, sdId, 'WC Test Folder');
      console.log('[WCCrossMachine] Created folder:', folder.id);

      // Create note1 in inst1 (will be auto-selected in inst1's editor)
      const note1Id = await createNoteViaAPI(inst1.window, sdId, folder.id, '');
      console.log('[WCCrossMachine] Created note1:', note1Id);

      // Sync folder + note1 to sd2
      await waitForFileSyncBarrier(simulator);

      // === Inst2 creates note2 in same folder (now visible in inst2) ===
      const sdId2 = await getFirstSdId(inst2.window);
      const note2Id = await createNoteViaAPI(inst2.window, sdId2, folder.id, '');
      console.log('[WCCrossMachine] Created note2:', note2Id);

      // Sync note2 to sd1
      await waitForFileSyncBarrier(simulator);

      // === Enable word count settings in both instances ===
      await enableWordCountSettings(inst1.window);
      await enableWordCountSettings(inst2.window);

      // === PART 1: Local typing updates folder word count ===
      // Navigate to WC Test Folder in inst1 to set folder context for word count
      await inst1.window.getByRole('button', { name: 'WC Test Folder', exact: true }).click();
      await inst1.window.waitForTimeout(500);

      // Select note1 (the "Untitled" note we just created) in the folder
      const noteListItem1 = inst1.window.locator('[data-testid="note-list-item"]').first();
      await noteListItem1.click();

      const editor1 = inst1.window.locator('.ProseMirror[contenteditable="true"]').first();
      await editor1.click();
      await editor1.pressSequentially('one two three four');
      console.log('[WCCrossMachine] Inst1 typed 4 words in note1');

      // Wait for debounce save + word count update in inst1
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Inst1 should show note=4, folder=4 (only note1 has content)
      await expect(async () => {
        const counts = await getWordCounts(inst1.window);
        console.log('[WCCrossMachine] Inst1 counts:', counts);
        expect(counts.note).toBe(4);
        expect(counts.folder).toBe(4);
      }).toPass({ timeout: 10000 });

      console.log('[WCCrossMachine] PASS: Inst1 shows note=4, folder=4');

      // === PART 2: After sync, inst2 sees note1's 4 words in folder count ===
      await waitForFileSyncBarrier(simulator);
      console.log('[WCCrossMachine] File sync complete (note1 → inst2)');

      // Wait for note1 to be synced and visible in inst2's DB (activity watcher must process it)
      await expect(async () => {
        const notesInFolder = await inst2.window.evaluate(
          async (params) => {
            const notes = await window.electronAPI.note.list(params.sdId);
            return notes.filter((n: { folderId: string | null }) => n.folderId === params.folderId)
              .length;
          },
          { sdId: sdId2, folderId: folder.id }
        );
        expect(notesInFolder).toBe(2);
      }).toPass({ timeout: 30000 });
      console.log('[WCCrossMachine] note1 confirmed in inst2 DB');

      // Navigate to the WC Test Folder in inst2 sidebar to set folder context
      await inst2.window.getByRole('button', { name: 'WC Test Folder', exact: true }).click();
      await inst2.window.waitForTimeout(500);

      // Select note2 (the empty "Untitled" note) — NOT note1 which already has content
      const note2Item = inst2.window.locator('[data-testid="note-list-item"]', {
        hasText: 'Untitled',
      });
      await note2Item.click();

      // Inst2's folder count should update live when note1 syncs (our fix)
      // Then inst2 types 4 words in note2
      const editor2 = inst2.window.locator('.ProseMirror[contenteditable="true"]').first();
      await editor2.click();
      await editor2.pressSequentially('one two three four');
      console.log('[WCCrossMachine] Inst2 typed 4 words in note2');

      await inst2.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Inst2: note=4 (note2), folder=8 (note1=4 synced + note2=4 typed)
      await expect(async () => {
        const counts = await getWordCounts(inst2.window);
        console.log('[WCCrossMachine] Inst2 counts:', counts);
        expect(counts.note).toBe(4);
        expect(counts.folder).toBe(8);
      }).toPass({ timeout: 15000 });

      console.log('[WCCrossMachine] PASS: Inst2 shows note=4, folder=8');

      // === PART 3: Inst1 sees folder=8 live (no navigation) ===
      await waitForFileSyncBarrier(simulator);
      console.log('[WCCrossMachine] File sync complete (note2 → inst1)');

      // Inst1 still has note1 selected (we never navigated away)
      // folder count should update live when note2 syncs
      await expect(async () => {
        const counts = await getWordCounts(inst1.window);
        console.log('[WCCrossMachine] Inst1 counts after sync:', counts);
        expect(counts.folder).toBe(8);
      }).toPass({ timeout: 15000 });

      console.log('[WCCrossMachine] PASS: Inst1 sees folder=8 live');
    },
    { timeout: 180000 }
  );
});
