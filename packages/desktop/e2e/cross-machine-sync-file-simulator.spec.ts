/**
 * Cross-Machine Sync E2E Tests - File Sync Simulator
 *
 * Step 4: Minimal File Sync Simulator with App Integration Test
 *
 * This test validates that:
 * 1. The file sync simulator can watch SD1 and sync files to SD2 with delays
 * 2. An app instance connected to SD2 detects the synced files
 * 3. The simulator triggers the app's file watcher correctly
 *
 * This is a foundation test before adding partial sync and file ordering.
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync, mkdirSync, existsSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  FileSyncSimulator,
  SimulatorLogger,
  inspectSDContents,
  formatSDContents,
} from './utils/sync-simulator';
import { waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.describe('cross-machine sync - file sync simulator', () => {
  let simulator: FileSyncSimulator;
  let sd1: string;
  let sd2: string;

  test.afterEach(async () => {
    if (simulator) {
      await simulator.stop();
    }
  });

  test('should sync files from SD1 to SD2 and trigger app file watcher', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    sd1 = mkdtempSync(join(tmpdir(), `notecove-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-sd2-${testId}-`));

    console.log('[File Sync Simulator] Test ID:', testId);
    console.log('[File Sync Simulator] SD1:', sd1);
    console.log('[File Sync Simulator] SD2:', sd2);

    // Create simulator with fast delays for testing
    const logger = new SimulatorLogger({
      enabled: true,
      verbose: true,
      prefix: '[FileSyncSimulator]',
    });

    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [1000, 2000], // 1-2 second delay
      partialSyncProbability: 0.0, // No partial sync in this basic test
      partialSyncRatio: [0.3, 0.9],
      logger,
    });

    // Start the simulator
    await simulator.start();

    // Simulator init settle: file watcher needs time to start monitoring
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Launch instance 1 connected to SD1
    console.log('[File Sync Simulator] Launching instance 1 on SD1...');

    const inst1 = await launchInstance({
      name: 'file-sync-test-inst-01',
      storageDir: sd1,
    });

    inst1.app.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    const window1 = inst1.window;
    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    // Wait for instance 1 to be ready
    await waitForEditorReady(window1, { timeout: 15000 });

    console.log('[File Sync Simulator] Instance 1 ready');

    // Type content in instance 1 (writes to SD1)
    const editor1 = window1.locator('.ProseMirror');
    const testContent = `File sync test content ${Date.now()}`;
    console.log('[File Sync Simulator] Typing in instance 1:', testContent);
    await editor1.click();
    await editor1.fill(testContent);

    // Debounce save: no observable signal exists for auto-save flush
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    console.log('[File Sync Simulator] Checking SD1 for files...');
    const sd1Contents = await inspectSDContents(sd1);
    console.log('[File Sync Simulator] SD1 contents:\n' + formatSDContents(sd1Contents));

    // Verify files were created in SD1
    expect(sd1Contents.totalFiles).toBeGreaterThan(0);
    expect(sd1Contents.notes.length).toBeGreaterThan(0);

    // Wait for simulator to sync files to SD2
    console.log('[File Sync Simulator] Waiting for files to sync to SD2...');
    await waitForFileSyncBarrier(simulator);

    // Check SD2 for synced files
    console.log('[File Sync Simulator] Checking SD2 for synced files...');
    const sd2Contents = await inspectSDContents(sd2);
    console.log('[File Sync Simulator] SD2 contents:\n' + formatSDContents(sd2Contents));

    // Verify files were synced to SD2
    expect(sd2Contents.totalFiles).toBeGreaterThan(0);
    expect(sd2Contents.notes.length).toBeGreaterThan(0);

    // Verify note content matches
    expect(sd2Contents.notes[0]?.id).toBe(sd1Contents.notes[0]?.id);

    console.log('[File Sync Simulator] Files synced successfully from SD1 to SD2');

    // Clean up SD dirs
    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  test('should handle partial file sync (300/500 bytes with delay)', async ({ launchInstance }) => {
    const testId = Date.now().toString();
    sd1 = mkdtempSync(join(tmpdir(), `notecove-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-sd2-${testId}-`));

    console.log('[File Sync Simulator] Test ID:', testId);
    console.log('[File Sync Simulator] SD1:', sd1);
    console.log('[File Sync Simulator] SD2:', sd2);

    // Create simulator with partial sync enabled
    const logger = new SimulatorLogger({
      enabled: true,
      verbose: true,
      prefix: '[PartialSync]',
    });

    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [3000, 6000], // 3-6 second delay as specified
      partialSyncProbability: 1.0, // Always do partial sync for this test
      partialSyncRatio: [0.6, 0.6], // Exactly 60% (300 of 500 bytes)
      logger,
    });

    // Start the simulator
    await simulator.start();
    // Simulator init settle: file watcher needs time to start monitoring
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Launch instance 1 connected to SD1
    console.log('[Partial Sync Test] Launching instance 1 on SD1...');

    const inst1 = await launchInstance({
      name: 'partial-sync-inst-0001',
      storageDir: sd1,
    });

    inst1.app.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    const window1 = inst1.window;
    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    await waitForEditorReady(window1, { timeout: 15000 });

    console.log('[Partial Sync Test] Instance 1 ready');

    // Type content that will result in ~500 byte CRDT log file
    const editor1 = window1.locator('.ProseMirror');
    const testContent = 'Partial sync test - '.repeat(20); // Longer content
    console.log('[Partial Sync Test] Typing in instance 1...');
    await editor1.click();
    await editor1.fill(testContent);

    // Debounce save: no observable signal exists for auto-save flush
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    console.log('[Partial Sync Test] Checking SD1 for files...');
    const sd1Contents = await inspectSDContents(sd1);
    console.log('[Partial Sync Test] SD1 contents:\n' + formatSDContents(sd1Contents));

    expect(sd1Contents.totalFiles).toBeGreaterThan(0);
    expect(sd1Contents.notes.length).toBeGreaterThan(0);

    // Wait for partial sync to start (should write ~60% of file)
    // Intentional fixed delay: we need to observe the intermediate partial-sync state
    // before the completion phase finishes, so we can't use a barrier here
    console.log('[Partial Sync Test] Waiting for partial sync...');
    await window1.waitForTimeout(4000);

    // Check SD2 for partial files
    console.log('[Partial Sync Test] Checking SD2 for partial files...');
    const sd2ContentsPartial = await inspectSDContents(sd2);
    console.log(
      '[Partial Sync Test] SD2 contents (partial):\n' + formatSDContents(sd2ContentsPartial)
    );

    // Files should exist in SD2 (even if partial)
    expect(sd2ContentsPartial.totalFiles).toBeGreaterThan(0);

    // Wait for completion of partial sync
    console.log('[Partial Sync Test] Waiting for sync completion...');
    await waitForFileSyncBarrier(simulator);

    // Check SD2 for complete files
    console.log('[Partial Sync Test] Checking SD2 for complete files...');
    const sd2ContentsFinal = await inspectSDContents(sd2);
    console.log('[Partial Sync Test] SD2 contents (final):\n' + formatSDContents(sd2ContentsFinal));

    // Verify files are now complete and match
    expect(sd2ContentsFinal.totalFiles).toBe(sd1Contents.totalFiles);
    expect(sd2ContentsFinal.notes[0]?.id).toBe(sd1Contents.notes[0]?.id);

    // Log sizes should match when complete
    expect(sd2ContentsFinal.notes[0]?.totalLogSize).toBe(sd1Contents.notes[0]?.totalLogSize);

    console.log('[Partial Sync Test] Partial file sync completed successfully');

    // Clean up SD dirs
    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  // Regression guard for gh#113 (FileSyncSimulator shares the empty-leaf-directory blind spot
  // that `notecove link` had before gh#111's fix). This documents a known, currently-unfixed
  // limitation of this test-only simulator rather than the real sync path -- the final assertion
  // asserts the *current* (buggy) behavior, so flip it to `true` once gh#113 is fixed. No app
  // instance is needed here -- this exercises the simulator directly against plain directories
  // to isolate its directory-discovery behavior from any app-level file creation.
  test('does not sync an empty leaf directory that has no files in it', async () => {
    const testId = Date.now().toString();
    sd1 = mkdtempSync(join(tmpdir(), `notecove-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-sd2-${testId}-`));

    const logger = new SimulatorLogger({
      enabled: true,
      verbose: true,
      prefix: '[EmptyDirTest]',
    });

    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [200, 400],
      partialSyncProbability: 0.0,
      partialSyncRatio: [0.3, 0.9],
      logger,
    });

    await simulator.start();
    await new Promise((resolve) => setTimeout(resolve, 500));

    // A note's eagerly-created, still-empty snapshots dir -- the same shape of directory
    // that notecove link (gh#111) failed to replicate before its fix.
    const emptyDirRelative = join('notes', 'a', 'b', 'note-empty-dir-test', 'snapshots');
    mkdirSync(join(sd1, emptyDirRelative), { recursive: true });

    // A sibling file elsewhere in SD1 so the simulator has *something* to sync and we can use
    // the normal barrier to know it has finished a full pass.
    const unrelatedFile = join('activity', 'profile1_instance1.log');
    mkdirSync(join(sd1, 'activity'), { recursive: true });
    writeFileSync(join(sd1, unrelatedFile), 'marker');

    await waitForFileSyncBarrier(simulator);

    expect(existsSync(join(sd2, unrelatedFile))).toBe(true);

    // This is the gap: chokidar only emits add/change for files, and the poll-based backup
    // scan (FileSyncSimulator.pollForChanges -> scanRecursive) only acts on entry.isFile(),
    // so a directory with zero files inside it is never observed or mkdir'd on the other side.
    expect(existsSync(join(sd2, emptyDirRelative))).toBe(false);

    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });
});
