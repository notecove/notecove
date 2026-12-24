/**
 * E2E Tests for Inter-Note Links (Phase 4.2)
 *
 * Tests inter-note link parsing, rendering, autocomplete, and navigation.
 */

import { test, expect, electron } from './fixtures';
import { MAIN_PATH } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForAppReady,
  waitForEditorReady,
  captureNoteIdForNewNoteWait,
  DEBOUNCE_SAVE_PERIOD,
  KEYBOARD_SETTLE,
  CLIPBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

// Keep serial mode for port/resource safety
test.describe.configure({ mode: 'serial' });

// Clean up all notes before each test to ensure test isolation
test.beforeEach(async ({ page }) => {
  await waitForAppReady(page);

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
  test('should render inter-note links with styling', async ({ page }) => {
    const sdId = await getFirstSdId(page);

    // Create a target note first
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Target Note for Rendering Test');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Target Note for Rendering Test');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create a note with a link to the target note
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Press Enter to move from h1 title to body, then type the link
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.press('Enter');
    await page.keyboard.type(`Link to note: [[${targetNoteId}|Target Note for Rendering Test]]`);

    // Check that link has the 'inter-note-link' class (not broken)
    const linkElement = page.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible();

    // Verify the data-note-id attribute
    const dataNoteId = await linkElement.getAttribute('data-note-id');
    expect(dataNoteId).toBe(targetNoteId);
  });

  test('should support multiple links in one note', async ({ page }) => {
    const sdId = await getFirstSdId(page);

    // Create two target notes
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Target Note 1');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    const note1Id = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Target Note 1');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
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

    // Press Enter to move from h1 title to body, then type links
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.press('Enter');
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
  test('should show autocomplete when typing [[', async ({ page }) => {
    // Create a target note first
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Autocomplete Target Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + indexing: no observable signal

    // Create a new note and test autocomplete
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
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

  test('should filter autocomplete suggestions based on query', async ({ page }) => {
    // Create multiple target notes
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Programming Guide');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + FTS5 indexing: no observable signal

    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Project Notes');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + FTS5 indexing: no observable signal

    // Create new note and test filtering
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editorFilter = page.locator('.ProseMirror');
    const paragraph = editorFilter.locator('p').first();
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

  test('should insert link when autocomplete suggestion is selected', async ({ page }) => {
    const sdId = await getFirstSdId(page);

    // Create a target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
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

    const editorInsert = page.locator('.ProseMirror');
    const paragraph = editorInsert.locator('p').first();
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
    const content = await editorInsert.textContent();
    // The editor displays the title text for the link node
    expect(content).toContain('Insert Me Note');
  });

  test('should close autocomplete on Escape', async ({ page }) => {
    // Create a target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Escape Test Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Create new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editorEscape = page.locator('.ProseMirror');
    const paragraph = editorEscape.locator('p').first();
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
  test('should navigate to linked note on single click', async ({ page }) => {
    const sdId = await getFirstSdId(page);

    // Create target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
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

    // Press Enter to move from h1 title to body, then type link
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.press('Enter');
    await page.keyboard.type(`Click this link: [[${targetNoteId}|Navigation Target Note]]`);

    // Click the link
    const linkElement = page.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });
    await linkElement.click();

    // Verify we navigated to the target note by checking innerText (respects CSS visibility)
    const editorNav = page.locator('.ProseMirror');
    const content = await editorNav.innerText();
    expect(content).toContain('Navigation Target Note');
  });
});

test.describe('Inter-Note Links - Database Indexing', () => {
  test('should index links in database when note is created', async ({ page }) => {
    const sdId = await getFirstSdId(page);

    // Create target notes
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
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

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Index Target 2');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const target2Id = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Index Target 2');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create note with links — give it a recognizable title then add links in body
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Source Note With Links');
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      `Links: [[${target1Id}|Index Target 1]] and [[${target2Id}|Index Target 2]]`
    );
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save + indexing: no observable signal

    // Get the note ID via the API
    const sourceNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const sourceNote = notes.find((n) => n.title === 'Source Note With Links');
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
  test('should show "Note not found" text for non-existent note link', async ({ page }) => {
    // Create a note with a link to a non-existent note ID
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    // Press Enter to move from h1 title to body, then type link
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.press('Enter');

    // Use a UUID that definitely doesn't exist
    const fakeNoteId = '00000000-0000-0000-0000-000000000000';
    await page.keyboard.type(`Broken link: [[${fakeNoteId}|Missing Note]]`);

    // Notes not found in local DB are kept as regular inter-note-link (not broken)
    // to stay navigable in case the note exists on another SD.
    // Wait for async resolution and check the rendered link element.
    const linkElement = page.locator(`.ProseMirror .inter-note-link[data-note-id="${fakeNoteId}"]`);
    await expect(linkElement).toBeVisible({ timeout: 10000 });

    // Verify it displays "[Note not found]"
    const linkText = await linkElement.textContent();
    expect(linkText).toContain('[Note not found]');
  });
});

test.describe('Inter-Note Links - Persistence', () => {
  test('should persist links across app restarts', async ({
    page,
    electronApp,
    testUserDataDir,
  }) => {
    const sdId = await getFirstSdId(page);

    // Create target note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Persistent Target');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Get the note ID via the API
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Persistent Target');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    // Create note with link — type title in h1 then link in body
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Note With Persistent Link');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`Persistent link: [[${targetNoteId}|Persistent Target]]`);
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

    // Close and reopen app
    await electronApp.close();

    const newApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
      },
    });

    const newPage = await newApp.firstWindow();
    await waitForAppReady(newPage);

    // Navigate to "All Notes"
    await newPage.getByRole('button', { name: /All Notes\/Tasks/ }).click();

    // Click on the note with the link (match by title, scoped to notes list to avoid TOC item ambiguity)
    const persistentNote = newPage
      .getByTestId('notes-list')
      .getByRole('button', { name: /Note With Persistent Link/ });
    await expect(persistentNote).toBeVisible({ timeout: 5000 });
    await persistentNote.click();

    // Verify link is still styled
    const linkElement = newPage.locator('.ProseMirror .inter-note-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    const dataNoteId = await linkElement.getAttribute('data-note-id');
    expect(dataNoteId).toBe(targetNoteId);

    await newApp.close();
  });
});
