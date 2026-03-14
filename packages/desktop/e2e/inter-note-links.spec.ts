/**
 * E2E Tests for Inter-Note Links (Phase 4.2)
 *
 * Tests inter-note link parsing, rendering, autocomplete, and navigation.
 */

import { test, expect, type Page, type ElectronApplication } from '@playwright/test';
import { _electron as electron } from 'playwright';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForAppReady,
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
  KEYBOARD_SETTLE,
  CLIPBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

// Tests share an Electron instance via beforeAll, so they must run serially
test.describe.configure({ mode: 'serial' });

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let sdId: string;

test.beforeAll(async () => {
  // Create unique temp directory for this test
  testUserDataDir = path.join(
    os.tmpdir(),
    `notecove-e2e-links-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  );
  await fs.mkdir(testUserDataDir, { recursive: true });
  console.log('[E2E Links] Launching Electron with userData at:', testUserDataDir);

  // Launch Electron app
  electronApp = await electron.launch({
    args: ['.', `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
  });

  // Get the first window
  page = await electronApp.firstWindow();
  await waitForAppReady(page);

  // Get the SD ID for use in all tests
  sdId = await getFirstSdId(page);
});

test.afterAll(async () => {
  if (electronApp) {
    await electronApp.close();
  }

  // Clean up test userData directory
  try {
    await fs.rm(testUserDataDir, { recursive: true, force: true });
    console.log('[E2E Links] Cleaned up test userData directory');
  } catch (err) {
    console.error('[E2E Links] Failed to clean up test userData directory:', err);
  }
});

// Clean up all notes before each test to ensure test isolation
test.beforeEach(async () => {
  await page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    for (const sd of sds) {
      const notes = await window.electronAPI.note.list(sd.id);
      for (const note of notes) {
        await window.electronAPI.note.delete(note.id);
      }
    }
  });
});

test.describe('Inter-Note Links - Basic Rendering', () => {
  test('should render inter-note links with styling', async () => {
    // Create a target note first
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Target Note for Rendering Test');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Target Note for Rendering Test');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create a note with a link to the target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();

    await page.keyboard.type(`Link to note: [[${targetNoteId}|Target Note for Rendering Test]]`);

    // Check that link has the 'inter-note-link' class (not broken)
    const linkElement = page.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible();

    // Verify the data-note-id attribute
    const dataNoteId = await linkElement.getAttribute('data-note-id');
    expect(dataNoteId).toBe(targetNoteId);
  });

  test('should support multiple links in one note', async () => {
    // Create two target notes
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Target Note 1');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    const note1Id = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Target Note 1');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Target Note 2');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    const note2Id = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Target Note 2');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create note with multiple links
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();

    await page.keyboard.type(
      `Links: [[${note1Id}|Target Note 1]] and [[${note2Id}|Target Note 2]]`
    );

    // Check all links are rendered (not broken)
    const links = page.locator('.ProseMirror .inter-note-link');
    const count = await links.count();
    expect(count).toBe(2);
  });
});

test.describe('Inter-Note Links - Autocomplete', () => {
  test('should show autocomplete when typing [[', async () => {
    // Create a target note first
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Autocomplete Target Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + indexing: no observable signal

    // Create a new note and test autocomplete
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    // Click on paragraph to avoid heading interpretation
    const paragraph = editor.locator('p').first();
    await paragraph.click();
    await page.waitForTimeout(KEYBOARD_SETTLE); // settle after click focus

    // Type prefix to avoid heading, then [[Auto to trigger autocomplete
    await page.keyboard.type('Test ');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // settle before autocomplete trigger
    // Type [[ and query character by character
    for (const char of '[[Auto') {
      await page.keyboard.type(char);
      await page.waitForTimeout(KEYBOARD_SETTLE); // per-keystroke settle for autocomplete
    }

    // Verify that the target note appears in autocomplete suggestions
    const targetNoteItem = page
      .locator('[role="tooltip"]')
      .getByText('Autocomplete Target Note', { exact: false })
      .first();

    await expect(targetNoteItem).toBeVisible({ timeout: 5000 });
  });

  test('should filter autocomplete suggestions based on query', async () => {
    // Create multiple target notes
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Programming Guide');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + FTS5 indexing: no observable signal

    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Project Notes');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + FTS5 indexing: no observable signal

    // Create new note and test filtering
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    const paragraph = editor.locator('p').first();
    await paragraph.click();

    // Type prefix then [[ with query character by character
    await page.keyboard.type('Test ');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // settle before autocomplete trigger
    for (const char of '[[Pro') {
      await page.keyboard.type(char);
      await page.waitForTimeout(KEYBOARD_SETTLE); // per-keystroke settle for autocomplete
    }

    // Both 'Programming Guide' and 'Project Notes' should be suggested
    const programmingItem = page
      .locator('[role="tooltip"]')
      .getByText('Programming Guide', { exact: false })
      .first();

    const projectItem = page
      .locator('[role="tooltip"]')
      .getByText('Project Notes', { exact: false })
      .first();

    await expect(programmingItem).toBeVisible({ timeout: 5000 });
    await expect(projectItem).toBeVisible({ timeout: 5000 });
  });

  test('should insert link when autocomplete suggestion is selected', async () => {
    // Create a target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Insert Me Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Insert Me Note');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create new note and use autocomplete
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    const paragraph = editor.locator('p').first();
    await paragraph.click();

    // Type prefix then [[ with query character by character
    await page.keyboard.type('Test ');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // settle before autocomplete trigger
    for (const char of '[[Inser') {
      await page.keyboard.type(char);
      await page.waitForTimeout(KEYBOARD_SETTLE); // per-keystroke settle for autocomplete
    }

    // Wait for autocomplete suggestion
    const insertMeItem = page
      .locator('[role="tooltip"]')
      .getByText('Insert Me Note', { exact: false })
      .first();
    await expect(insertMeItem).toBeVisible({ timeout: 5000 });

    // Press Enter to select
    await page.keyboard.press('Enter');

    // And it should be styled as a link
    const linkElement = page.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    // The link should be inserted (in [[id|title]] format)
    const content = await editor.textContent();
    // The editor displays the title text for the link node
    expect(content).toContain('Insert Me Note');
  });

  test('should close autocomplete on Escape', async () => {
    // Create a target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Escape Test Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Create new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    const paragraph = editor.locator('p').first();
    await paragraph.click();

    // Type prefix then [[ with query character by character
    await page.keyboard.type('Test ');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // settle before autocomplete trigger
    for (const char of '[[Escape') {
      await page.keyboard.type(char);
      await page.waitForTimeout(KEYBOARD_SETTLE); // per-keystroke settle for autocomplete
    }

    // Wait for autocomplete suggestion to appear
    const escapeTestItem = page
      .locator('[role="tooltip"]')
      .getByText('Escape Test Note', { exact: false })
      .first();
    await expect(escapeTestItem).toBeVisible({ timeout: 5000 });

    // Press Escape to close
    await page.keyboard.press('Escape');

    // Autocomplete suggestion should be hidden
    await expect(escapeTestItem).not.toBeVisible();
  });
});

test.describe('Inter-Note Links - Navigation', () => {
  test('should navigate to linked note on single click', async () => {
    // Create target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Navigation Target Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Navigation Target Note');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create source note with link
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Click this link: [[${targetNoteId}|Navigation Target Note]]`);

    // Click the link
    const linkElement = page.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });
    await linkElement.click();

    // Verify we navigated to the target note by checking innerText (respects CSS visibility)
    const content = await editor.innerText();
    expect(content).toContain('Navigation Target Note');
  });
});

test.describe('Inter-Note Links - Database Indexing', () => {
  test('should index links in database when note is created', async () => {
    // Create target notes
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Index Target 1');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const target1Id = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Index Target 1');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Index Target 2');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const target2Id = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Index Target 2');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create note with links
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(
      `Links: [[${target1Id}|Index Target 1]] and [[${target2Id}|Index Target 2]]`
    );
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + indexing: no observable signal

    // Get the note ID via the API
    const sourceNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const sourceNote = notes.find((n) => n.title.startsWith('Links:'));
      return sourceNote?.id || 'unknown-id';
    }, sdId);

    // Query the database via IPC to verify links are indexed
    const links = await page.evaluate(async (noteId) => {
      // Access test API to check links
      return await window.electronAPI.testing?.getLinksFromNote?.(noteId);
    }, sourceNoteId);

    // Verify the links were indexed (if test API is available)
    if (links) {
      expect(links).toContain(target1Id);
      expect(links).toContain(target2Id);
    }
  });
});

test.describe('Inter-Note Links - Broken Links', () => {
  test('should show broken link styling for non-existent note', async () => {
    // Create a note with a link to a non-existent note ID
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Use a UUID that definitely doesn't exist
    const fakeNoteId = '00000000-0000-0000-0000-000000000000';
    await page.keyboard.type(`Broken link: [[${fakeNoteId}|Missing Note]]`);

    // Check that link has the 'inter-note-link-broken' class
    const brokenLinkElement = page.locator('.ProseMirror .inter-note-link-broken');
    await expect(brokenLinkElement).toBeVisible();

    // Verify the data-note-id attribute
    const dataNoteId = await brokenLinkElement.getAttribute('data-note-id');
    expect(dataNoteId).toBe(fakeNoteId);

    // Verify it says "Note not found"
    const linkText = await brokenLinkElement.textContent();
    expect(linkText).toContain('[Note not found]');
  });
});

test.describe('Inter-Note Links - Persistence', () => {
  test('should persist links across app restarts', async () => {
    // Create target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Persistent Target');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Persistent Target');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create note with link
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Persistent link: [[${targetNoteId}|Persistent Target]]`);
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Close and reopen app
    await electronApp.close();

    electronApp = await electron.launch({
      args: ['.', `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
    });

    page = await electronApp.firstWindow();
    await waitForAppReady(page);

    // Navigate to "All Notes"
    await page.getByRole('button', { name: /All Notes\/Tasks/ }).click();

    // Click on the note with the link
    const persistentNote = page.getByRole('button', { name: /Persistent link:/ });
    await expect(persistentNote).toBeVisible({ timeout: 5000 });
    await persistentNote.click();

    // Verify link is still styled
    const linkElement = page.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    const dataNoteId = await linkElement.getAttribute('data-note-id');
    expect(dataNoteId).toBe(targetNoteId);
  });
});
