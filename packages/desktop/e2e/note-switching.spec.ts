/**
 * Note Switching E2E Tests
 *
 * Tests for bugs found in Phase 2.5.2:
 * 1. Title updates when editing notes
 * 2. Content persists when switching between notes
 * 3. Multi-window: switching away from note in one window doesn't clear it in other windows
 *
 * NOTE: These tests are state-dependent (each test relies on state from previous tests),
 * so they use manual beforeAll/afterAll shared-instance setup instead of per-test fixtures.
 */

import { test, expect, electron, MAIN_PATH, clearMacOSSavedState } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { join } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import {
  waitForAppReady,
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let window1: Page;
let testUserDataDir: string;

test.describe('Note Switching', () => {
  test.beforeAll(async () => {
    clearMacOSSavedState();

    // Create a unique temporary directory for this test's userData
    testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-'));
    console.log('[Note Switching E2E] Launching Electron with main process at:', MAIN_PATH);
    console.log('[Note Switching E2E] Using fresh userData directory:', testUserDataDir);

    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
      },
      timeout: 60000,
    });

    // Get the first window
    window1 = await electronApp.firstWindow();

    // Listen to console messages
    window1.on('console', (msg) => {
      console.log('[Window1]:', msg.text());
    });

    await window1.waitForSelector('body', { timeout: 10000 });
    console.log('[Note Switching E2E] Window loaded');

    // Wait for app to be ready
    await waitForAppReady(window1);
  });

  test.afterAll(async () => {
    console.log('[Note Switching E2E] Closing Electron app');
    await electronApp.close();

    // Clean up the temporary user data directory
    try {
      rmSync(testUserDataDir, { recursive: true, force: true });
      console.log('[Note Switching E2E] Cleaned up test userData directory:', testUserDataDir);
    } catch (err) {
      console.error('[Note Switching E2E] Failed to clean up test userData directory:', err);
    }

    clearMacOSSavedState();
  });

  test('should update note title when editing', async () => {
    console.log('[Test] Starting title update test');

    // Create a new note
    const createButton = window1.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(window1);

    // Type some content with a title - use keyboard.type + Enter for proper paragraphs
    const editor = window1.locator('.ProseMirror');
    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all (clear welcome content if any)
    await window1.keyboard.type('Test Title');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('This is the content');

    // Retrying assertion covers the debounce auto-save period
    const middlePanel = window1.locator('#middle-panel');
    const notesList = middlePanel.locator('text=Test Title').first();
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Edit the title - clear all and retype with new title
    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Updated Title');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('This is the content');

    // Retrying assertion covers the debounce auto-save period
    const updatedTitle = middlePanel.locator('text=Updated Title').first();
    await expect(updatedTitle).toBeVisible({ timeout: 5000 });

    console.log('[Test] Title update test passed');
  });

  test('should preserve note content when switching away and back', async () => {
    console.log('[Test] Starting content persistence test');

    // Create first note with content - use keyboard.type + Enter for proper paragraphs
    const createButton = window1.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(window1);

    const editor = window1.locator('.ProseMirror');
    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('First Note Content');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('This should persist');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before creating next note

    // Create second note
    await createButton.click();
    await waitForEditorReady(window1);

    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Second Note Content');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before switching notes

    // Click back to first note
    const firstNoteButton = window1.locator('text=First Note Content').first();
    await firstNoteButton.click();
    await waitForEditorReady(window1);

    // Verify first note content is still there
    const editorContent = await editor.textContent();
    expect(editorContent).toContain('First Note Content');
    expect(editorContent).toContain('This should persist');

    console.log('[Test] Content persistence test passed');
  });

  test('should not corrupt note content on rapid note switching (unmount race condition)', async () => {
    console.log('[Test] Starting rapid switching/unmount race condition test');

    // Create first note with specific content - use keyboard.type + Enter for proper paragraphs
    const createButton = window1.getByTitle('Create note');
    await createButton.click();
    await waitForEditorReady(window1);

    const editor = window1.locator('.ProseMirror');
    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Note One Title');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('This is important content that must not be lost');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before creating next note

    // Create second note
    await createButton.click();
    await waitForEditorReady(window1);
    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Note Two Title');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('Second note content');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before creating next note

    // Create third note
    await createButton.click();
    await waitForEditorReady(window1);
    await editor.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Note Three Title');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('Third note');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before rapid switching begins

    // Rapidly switch between notes to trigger potential unmount race condition
    // This tests the fix for the bug where unmounting the editor before note finishes
    // loading would extract empty content and save "Untitled" + empty text
    const middlePanel = window1.locator('#middle-panel');

    // Click note 1
    const note1Button = middlePanel.locator('text=Note One Title').first();
    await note1Button.click();
    // eslint-disable-next-line playwright/no-wait-for-timeout -- intentional brief settle to simulate rapid user switching; no observable condition to wait for
    await window1.waitForTimeout(200);

    // Quickly click note 2 (triggers unmount of note 1 editor)
    const note2Button = middlePanel.locator('text=Note Two Title').first();
    await note2Button.click();
    // eslint-disable-next-line playwright/no-wait-for-timeout -- intentional brief settle to simulate rapid user switching; no observable condition to wait for
    await window1.waitForTimeout(200);

    // Quickly click note 3 (triggers unmount of note 2 editor)
    const note3Button = middlePanel.locator('text=Note Three Title').first();
    await note3Button.click();
    // eslint-disable-next-line playwright/no-wait-for-timeout -- intentional brief settle to simulate rapid user switching; no observable condition to wait for
    await window1.waitForTimeout(200);

    // Quickly click back to note 1 (triggers unmount of note 3 editor)
    await note1Button.click();
    await waitForEditorReady(window1);

    // Verify note 1 content is NOT corrupted to "Untitled" or empty
    // This verifies the unmount cleanup effect respects the loading flag
    const editorContent = await editor.textContent();
    expect(editorContent).toContain('Note One Title');
    expect(editorContent).toContain('This is important content that must not be lost');

    // Verify title in notes list is NOT "Untitled"
    await expect(note1Button).toBeVisible();
    const note1Text = await note1Button.textContent();
    expect(note1Text).toContain('Note One Title');
    expect(note1Text).not.toContain('Untitled');

    // Check all three notes preserved their content
    await note2Button.click();
    await waitForEditorReady(window1);
    const content2 = await editor.textContent();
    expect(content2).toContain('Note Two Title');
    expect(content2).toContain('Second note content');

    await note3Button.click();
    await waitForEditorReady(window1);
    const content3 = await editor.textContent();
    expect(content3).toContain('Note Three Title');
    expect(content3).toContain('Third note');

    console.log('[Test] Rapid switching/unmount race condition test passed');
  });
});

test.describe('Note Switching - Multi-Window', () => {
  let window2: Page;
  let testUserDataDir2: string;

  test.beforeAll(async () => {
    clearMacOSSavedState();

    // Create a unique temporary directory for this test's userData
    testUserDataDir2 = mkdtempSync(join(tmpdir(), 'notecove-e2e-'));
    console.log('[Multi-Window E2E] Launching Electron with main process at:', MAIN_PATH);
    console.log('[Multi-Window E2E] Using fresh userData directory:', testUserDataDir2);

    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
      },
      timeout: 60000,
    });

    // Get the first window
    window1 = await electronApp.firstWindow();
    window1.on('console', (msg) => {
      console.log('[Window1]:', msg.text());
    });

    await window1.waitForSelector('body', { timeout: 10000 });
    await waitForAppReady(window1);
  });

  test.afterAll(async () => {
    console.log('[Multi-Window E2E] Closing Electron app');
    await electronApp.close();

    // Clean up the temporary user data directory
    try {
      rmSync(testUserDataDir2, { recursive: true, force: true });
      console.log('[Multi-Window E2E] Cleaned up test userData directory:', testUserDataDir2);
    } catch (err) {
      console.error('[Multi-Window E2E] Failed to clean up test userData directory:', err);
    }

    clearMacOSSavedState();
  });

  test('should not clear content in window 2 when switching away in window 1', async () => {
    console.log('[Test] Starting multi-window content persistence test');

    // Create a note in window 1 - use keyboard.type + Enter for proper paragraphs
    const createButton1 = window1.getByTitle('Create note');
    await createButton1.click();
    await waitForEditorReady(window1);

    const editor1 = window1.locator('.ProseMirror');
    await editor1.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Multi-Window Test Content');
    await window1.keyboard.press('Enter');
    await window1.keyboard.type('Should persist across windows');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before note is visible in window 2

    // Open a second window using the test window creation
    await window1.evaluate(() => {
      (window as any).electronAPI.testing.createWindow();
    });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- OS window creation has no observable signal from the renderer process
    await window1.waitForTimeout(2000);

    // Get the second window
    const windows = electronApp.windows();
    window2 = windows[windows.length - 1];

    window2.on('console', (msg) => {
      console.log('[Window2]:', msg.text());
    });

    await window2.waitForSelector('body', { timeout: 10000 });
    await waitForAppReady(window2);

    // Click the note in window 2 to load it
    const noteButton2 = window2.locator('text=Multi-Window Test Content').first();
    await expect(noteButton2).toBeVisible({ timeout: 10000 });
    await noteButton2.click();
    await waitForEditorReady(window2);

    // Verify content is visible in window 2 using retrying assertion
    const editor2 = window2.locator('.ProseMirror');
    await expect(editor2).toContainText('Multi-Window Test Content', { timeout: 10000 });
    let content2 = await editor2.textContent();
    expect(content2).toContain('Multi-Window Test Content');

    // Create another note in window 1 (switches away from the first note)
    await createButton1.click();
    await waitForEditorReady(window1);
    await editor1.click();
    await window1.keyboard.press('Meta+a'); // Select all
    await window1.keyboard.type('Different Note');
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Debounce auto-save must complete before checking window 2 state

    // Verify content is STILL visible in window 2
    content2 = await editor2.textContent();
    expect(content2).toContain('Multi-Window Test Content');
    expect(content2).toContain('Should persist across windows');

    console.log('[Test] Multi-window content persistence test passed');
  });
});
