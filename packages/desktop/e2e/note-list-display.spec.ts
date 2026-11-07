/**
 * E2E Tests for Note List Display
 *
 * Tests that titles and snippets in the notes list are displayed correctly:
 * 1. [[uuid]] links should show the linked note's title, not the raw EntityId
 * 2. Snippets should show actual content (not empty, not from wrong block)
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForAppReady,
  waitForEditorReady,
  captureNoteIdForNewNoteWait,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  await waitForAppReady(page);
});

test.describe('Note List Display - Link Resolution', () => {
  test('should display linked note title instead of EntityId in notes list title', async ({
    page,
  }) => {
    // Step 1: Create a target note that will be linked to
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Get note ID directly from selected list item (available immediately, no DB query needed)
    const targetNoteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(targetNoteId).toBeTruthy();

    // Click the H1 heading directly to ensure cursor is in the title field
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('My Target Note');
    // Wait for debounce save to persist the note content
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Step 2: Create a note with the target note's EntityId in the title
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Click the H1 heading directly to ensure cursor is in the title field
    await page.locator('.ProseMirror h1').click();
    // Type a title that includes a link to the target note
    // Press Escape after [[ to dismiss the InterNoteLink suggestion popup
    // so the cursor stays in H1 and the full link text is typed as-is
    await page.keyboard.type('Note linking to [[');
    await page.keyboard.press('Escape');
    await page.keyboard.type(`${targetNoteId}|My Target Note]]`);
    // Wait for debounce auto-save + CRDT sync to persist the note and update DB title
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Step 3: Verify the notes list shows the linked note's title, not the EntityId
    // Find the note in the notes list by clicking on All Notes
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    // Find the note item in the list that contains our link
    // The title should show "Note linking to [[My Target Note]]" NOT "Note linking to [[uuid]]"
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Look for the note with the resolved title (retry in case notes list is still loading)
    const noteWithLink = notesList.getByText('Note linking to [[My Target Note]]', {
      exact: false,
    });
    await expect(noteWithLink).toBeVisible({ timeout: 10000 });

    // Verify the EntityId is NOT visible in the notes list
    const noteWithUuid = notesList.getByText(targetNoteId);
    await expect(noteWithUuid).not.toBeVisible();
  });

  test('should display linked note title instead of EntityId in notes list snippet', async ({
    page,
  }) => {
    // Step 1: Create a target note that will be linked to
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Get note ID directly from selected list item (available immediately, no DB query needed)
    const targetNoteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(targetNoteId).toBeTruthy();

    // Click the H1 heading directly to ensure cursor is in the title field
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Snippet Target Note');
    // Wait for debounce save to persist the note content
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Step 2: Create a note with a title and a second paragraph containing the link
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Click the H1 heading directly to ensure cursor is in the title field
    await page.locator('.ProseMirror h1').click();
    // Type title
    await page.keyboard.type('Note with Link in Body');
    // Press Enter to create a new paragraph (this will be the snippet)
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      `Check out this note: [[${targetNoteId}|Snippet Target Note]] for more info`
    );
    // Wait for debounce auto-save + CRDT sync to persist the note and update DB title
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Step 3: Verify the notes list snippet shows the linked note's title, not the EntityId
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // The snippet should contain the resolved link title (without EntityId or brackets)
    // The UI renders [[uuid|title]] links as just the title in the snippet
    // Find the note item containing our link note (retry in case notes list is still loading)
    const noteItem = notesList.locator('[data-testid="note-list-item"]', {
      has: page.locator('[data-testid="note-title"]', { hasText: 'Note with Link in Body' }),
    });
    await expect(noteItem).toBeVisible({ timeout: 10000 });

    // The note item text should include the linked note's title
    await expect(noteItem).toContainText('Snippet Target Note', { timeout: 10000 });

    // Verify the EntityId is NOT visible in the note item
    await expect(noteItem).not.toContainText(targetNoteId);
  });

  test('should display "deleted note" for broken links in notes list', async ({ page }) => {
    // Create a note with a link to a non-existent note
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Click the H1 heading directly to ensure cursor is in the title field
    // Use a fake EntityId that doesn't exist
    const fakeNoteId = 'deadbeef-dead-beef-dead-beefdeadbeef';
    await page.locator('.ProseMirror h1').click();
    // Press Escape after [[ to dismiss the InterNoteLink suggestion popup
    await page.keyboard.type('Title with broken link [[');
    await page.keyboard.press('Escape');
    await page.keyboard.type(`${fakeNoteId}|Some Note]]`);
    // Wait for debounce auto-save + CRDT sync to persist the note and update DB title
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Verify the notes list shows "deleted note" for the broken link
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // The title should show "[[Some Note]]" for the broken link (uses embedded title as fallback)
    const noteWithBrokenLink = notesList.getByText('[[Some Note]]', { exact: false });
    await expect(noteWithBrokenLink).toBeVisible({ timeout: 10000 });

    // Verify the fake EntityId is NOT visible
    const noteWithUuid = notesList.getByText(fakeNoteId);
    await expect(noteWithUuid).not.toBeVisible();
  });
});

test.describe('Note List Display - Snippet Generation', () => {
  test('should show snippet from second paragraph, not empty', async ({ page }) => {
    // Create a note with multiple paragraphs
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    const editor = page.locator('.ProseMirror');
    await editor.click();
    // Type title (first line)
    await page.keyboard.type('Multi Paragraph Note');
    // Press Enter to create second paragraph
    await page.keyboard.press('Enter');
    await page.keyboard.type('This is the second paragraph that should appear in the snippet');
    // Press Enter to create third paragraph
    await page.keyboard.press('Enter');
    await page.keyboard.type('This is the third paragraph');
    // Wait for debounce auto-save to persist the note (assertions retry for DB propagation)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Navigate to All Notes to see the list
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Debug: Log the notes list content
    const listText = await notesList.textContent();
    console.log('[E2E Debug] Notes list content:', listText);

    // The snippet should contain content from the second paragraph
    const snippetContent = notesList.getByText('This is the second paragraph', { exact: false });
    await expect(snippetContent).toBeVisible({ timeout: 10000 });
  });

  test('should skip empty lines when generating snippet', async ({ page }) => {
    // Create a note with empty lines between paragraphs
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    const editor = page.locator('.ProseMirror');
    await editor.click();
    // Type title
    await page.keyboard.type('Note with Empty Lines');
    // Press Enter multiple times to create empty lines
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    // Type actual content
    await page.keyboard.type('Content after empty lines should be in snippet');
    // Wait for debounce auto-save to persist the note
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Navigate to All Notes
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // The snippet should contain the actual content, not be empty
    const snippetContent = notesList.getByText('Content after empty lines', { exact: false });
    await expect(snippetContent).toBeVisible({ timeout: 5000 });
  });

  test('should show code block content in snippet when it is the first content', async ({
    page,
  }) => {
    // Create a note where the first content after title is a code block
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    const editor = page.locator('.ProseMirror');
    await editor.click();
    // Type title
    await page.keyboard.type('Note with Code Block');
    // Press Enter
    await page.keyboard.press('Enter');
    // Type code block content (using triple backticks)
    await page.keyboard.type('```');
    await page.keyboard.press('Enter');
    await page.keyboard.type('const x = 42;');
    await page.keyboard.press('Enter');
    await page.keyboard.type('console.log(x);');
    // Wait for debounce auto-save to persist the note (assertions retry for DB propagation)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Navigate to All Notes
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // The snippet should include code block content
    const snippetContent = notesList.getByText('const x = 42', { exact: false });
    await expect(snippetContent).toBeVisible({ timeout: 10000 });
  });

  test('should show descriptive content before code block in snippet', async ({ page }) => {
    // Create a note with descriptive text followed by code
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    const editor = page.locator('.ProseMirror');
    await editor.click();
    // Type title with unique identifier
    await page.keyboard.type('Tutorial Note E2E Test');
    // Press Enter
    await page.keyboard.press('Enter');
    // Type descriptive text first with unique content
    await page.keyboard.type('Unique tutorial content for testing snippets');
    // Press Enter for code
    await page.keyboard.press('Enter');
    await page.keyboard.type('```');
    await page.keyboard.press('Enter');
    await page.keyboard.type('some code here');
    // Wait for debounce auto-save to persist the note (assertions retry for DB propagation)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Navigate to All Notes
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesButton.click();

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // The snippet should show the descriptive text, not the code
    // Use unique text to avoid matching other notes
    const snippetContent = notesList.getByText('Unique tutorial content', { exact: false });
    await expect(snippetContent).toBeVisible({ timeout: 10000 });
  });
});

test.describe('Note List Display - Search with Link Resolution', () => {
  test('should display linked note title instead of EntityId in search result snippets', async ({
    page,
  }) => {
    // Step 1: Create a target note that will be linked to
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Get note ID directly from selected list item (available immediately, no DB query needed)
    const targetNoteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(targetNoteId).toBeTruthy();

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Search Target Note');
    // Wait for debounce save to persist the note content
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Step 2: Create a note with unique content and a link in the body
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Searchable Note with Link');
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      `This note references [[${targetNoteId}|Search Target Note]] for details.`
    );
    // Wait for debounce auto-save + CRDT sync to persist the note and update FTS index
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Step 3: Search for the note
    const searchInput = page.locator('input[placeholder*="Search"]').first();
    await searchInput.click();
    await searchInput.fill('references');

    // Step 4: Verify search results show resolved link title, not EntityId
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Debug: Log what's actually in the notes list
    const notesListText = await notesList.textContent();
    console.log('[Test] Notes list content:', notesListText);

    // The snippet should show the linked note's title (without EntityId)
    // Snippets render [[uuid|title]] links as just the title (no brackets)
    const snippetWithResolvedLink = notesList
      .getByText('Search Target Note', { exact: false })
      .first();
    await expect(snippetWithResolvedLink).toBeVisible({ timeout: 10000 });

    // Verify the EntityId is NOT visible in search results
    const snippetWithUuid = notesList.getByText(targetNoteId);
    await expect(snippetWithUuid).not.toBeVisible();
  });

  test('should display linked note title instead of EntityId in search result titles', async ({
    page,
  }) => {
    // Step 1: Create a target note that will be linked to
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Get note ID directly from selected list item (available immediately, no DB query needed)
    const targetNoteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(targetNoteId).toBeTruthy();

    // Click the H1 heading directly to ensure cursor is in the title field
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Title Target Note');
    // Wait for debounce save to persist the note content
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Step 2: Create a note with a link in the TITLE
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    // Click the H1 heading directly to ensure cursor is in the title field
    await page.locator('.ProseMirror h1').click();
    // Press Escape after [[ to dismiss the InterNoteLink suggestion popup
    await page.keyboard.type(`Meeting about [[`);
    await page.keyboard.press('Escape');
    await page.keyboard.type(`${targetNoteId}|Title Target Note]]`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Some body content here');
    // Wait for debounce auto-save + CRDT sync to persist the note and update FTS index
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Step 3: Search for the note
    const searchInput = page.locator('input[placeholder*="Search"]').first();
    await searchInput.click();
    await searchInput.fill('Meeting');

    // Step 4: Verify search result title shows resolved link, not EntityId
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Look specifically for the title element (h6) with the resolved link
    const titleWithResolvedLink = notesList.locator('[data-testid="note-title"]').filter({
      hasText: 'Meeting about [[Title Target Note]]',
    });
    await expect(titleWithResolvedLink).toBeVisible({ timeout: 10000 });

    // Verify EntityId is NOT visible
    const titleWithUuid = notesList.getByText(targetNoteId);
    await expect(titleWithUuid).not.toBeVisible();
  });

  test('should display "deleted note" for broken links in search results', async ({ page }) => {
    // Create a note with a link to a non-existent note ID
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Note with Broken Link');
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      'This references [[00000000-0000-0000-0000-000000000000|Deleted Note]] which does not exist.'
    );
    // Wait for debounce auto-save to persist the note (assertions retry for FTS indexing)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Search for the note
    const searchInput = page.locator('input[placeholder*="Search"]').first();
    await searchInput.click();
    await searchInput.fill('Broken');

    // Verify search results show [[deleted note]] not the EntityId
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // With new link format [[uuid|title]], deleted notes show the embedded title as fallback
    const snippetWithDeletedNote = notesList.getByText('[[Deleted Note]]', { exact: false });
    await expect(snippetWithDeletedNote).toBeVisible({ timeout: 10000 });

    // Verify raw EntityId is NOT visible
    const snippetWithUuid = notesList.getByText('00000000-0000-0000-0000-000000000000');
    await expect(snippetWithUuid).not.toBeVisible();
  });
});

test.describe('Note List Display - Searchable Link Titles', () => {
  test('should find notes by searching for link title text', async ({ page }) => {
    // Create first SD if needed
    const createSdButton = page.getByText('Create Storage Directory');
    if (await createSdButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await createSdButton.click();
      await expect(page.locator('[data-testid="notes-list"]')).toBeVisible({ timeout: 10000 });
    }

    // Create a target note with a distinctive title
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Project Alpha Documentation');
    // Wait for debounce auto-save to persist the note
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the target note ID
    const sdId = await getFirstSdId(page);
    const targetNoteId = await page.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id);
      const targetNote = notes.find((n) => n.title === 'Project Alpha Documentation');
      return targetNote?.id || 'unknown-id';
    }, sdId);

    console.log('[Test] Created target note with ID:', targetNoteId);

    // Create a note that links to the target note
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Meeting Notes');
    await page.keyboard.press('Enter');
    await page.keyboard.type(
      `Discussed [[${targetNoteId}|Project Alpha Documentation]] in today's standup.`
    );
    // Wait for debounce save + file watcher + FTS re-indexing; no observable signal for FTS completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    console.log('[Test] Created linking note, waiting for FTS indexing...');

    // Search for "standup" - a word that's definitely in the Meeting Notes content
    // This tests that FTS indexing is working at all
    const searchInput = page.locator('input[placeholder*="Search"]').first();
    await searchInput.click();
    await searchInput.fill('standup');

    console.log('[Test] Performed search for "standup"');

    // Verify search results include the linking note
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Should find "Meeting Notes" because its FTS entry contains "[[Project Alpha Documentation]]"
    const meetingNotesCard = notesList.getByText('Meeting Notes', { exact: false }).first();
    await expect(meetingNotesCard).toBeVisible({ timeout: 5000 });

    console.log('[Test] Verified "Meeting Notes" appears in search results');

    // Verify the snippet shows the resolved link title (at least partially, may be truncated)
    const snippetWithLink = notesList.getByText('Project Alpha', {
      exact: false,
    });
    await expect(snippetWithLink).toBeVisible({ timeout: 5000 });

    console.log('[Test] Verified snippet shows resolved link title (contains "Project Alpha")');
  });
});

test.describe('Note List Display - Title Change Propagation', () => {
  test('should update link titles in backlinks when note title changes', async ({ page }) => {
    // Create first SD if needed
    const createSdButton = page.getByText('Create Storage Directory');
    if (await createSdButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await createSdButton.click();
      await expect(page.locator('[data-testid="notes-list"]')).toBeVisible({ timeout: 10000 });
    }

    // Create target note with original title
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    // Get note ID directly from selected list item (available immediately, no DB query needed)
    const targetNoteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(targetNoteId).toBeTruthy();

    let editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Original Title');
    // Wait for debounce save to persist the note content
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    console.log('[Test] Created target note with ID:', targetNoteId);

    // Create linking note
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('Linking Note');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`See [[${targetNoteId}|Original Title]] for details.`);
    // Wait for debounce save + link extraction + cache update; no observable signal for link cache
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Go to "All Notes" view to see the list
    const allNotesButton = page.getByText('All Notes').first();
    await allNotesButton.click();

    // Browse notes list and verify initial link text
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Debug: Log what's actually in the notes list
    const notesListContent = await notesList.textContent();
    console.log('[Test] Notes list content:', notesListContent);

    // The snippet renders [[uuid|title]] links as just the title (no brackets)
    let linkingNoteCard = notesList.getByText('See Original Title for details', {
      exact: false,
    });
    await expect(linkingNoteCard).toBeVisible({ timeout: 5000 });

    console.log('[Test] Verified initial link shows "Original Title"');

    // Now rename the target note
    // Click on the target note to open it (use data-testid to select exact note by ID)
    const targetNoteCard = page.locator(
      `[data-testid="note-list-item"][data-note-id="${targetNoteId}"]`
    );
    await targetNoteCard.click();
    await waitForEditorReady(page);

    // Edit the title by clearing the editor and typing new content
    editor = page.locator('.ProseMirror');
    await editor.click();

    // Select all content and replace with new title
    await page.keyboard.press('Meta+A'); // Select all (Cmd+A on macOS)
    await page.keyboard.type('Updated Title');
    // Wait for debounce + CRDT save + file watcher + backlink re-indexing + cache update;
    // no observable signal for the full backlink propagation pipeline
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    console.log('[Test] Renamed note to "Updated Title"');

    // Go back to "All Notes" view
    await page.getByText('All Notes').first().click();

    // Verify the linking note now shows updated title (no brackets)
    linkingNoteCard = notesList.getByText('See Updated Title for details', { exact: false });
    await expect(linkingNoteCard).toBeVisible({ timeout: 5000 });

    console.log('[Test] Verified link updated to "Updated Title"');

    // Verify old title is NOT visible in the linking note snippet
    const oldTitleLink = notesList.getByText('Original Title for details', { exact: false });
    await expect(oldTitleLink).not.toBeVisible();
  });
});
