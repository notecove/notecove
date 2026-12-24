/**
 * E2E tests for Presentation Mode
 *
 * Tests the Presentation window and Speaker Notes window functionality.
 *
 * Covered:
 * - Presentation window opens via API
 * - Speaker Notes window auto-opens alongside
 * - Slide title is rendered
 * - Keyboard navigation advances/retreats slides
 * - Speaker Notes window closes when Presentation window closes
 *
 * Window identification note:
 * The app uses a window pool — presentation and speaker notes windows are
 * pre-existing pool windows that receive a `window:configure` IPC rather
 * than being newly created (so `waitForEvent('window')` catches pool
 * replenishment windows, not the actual presentation windows). We identify
 * the correct windows by polling for content unique to each window type.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import {
  waitForAppReady,
  captureNoteIdForNewNoteWait,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Poll all non-main windows looking for the first one that contains `selector`.
 * Returns the matching Page or undefined on timeout.
 */
async function waitForWindowWithSelector(
  app: ElectronApplication,
  excludePage: Page,
  selector: string,
  timeout = 20000
): Promise<Page | undefined> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const win of app.windows()) {
      if (win === excludePage) continue;
      const found = await win
        .locator(selector)
        .isVisible({ timeout: 500 })
        .catch(() => false);
      if (found) return win;
    }
    await new Promise<void>((r) => setTimeout(r, 300));
  }
  return undefined;
}

/**
 * Create a note with two-slide presentation content.
 * Uses TipTap's `Meta+Alt+1` keyboard shortcut to reliably create H1 headings.
 * Returns the note ID.
 */
async function createPresentationNote(page: Page): Promise<string> {
  const createButton = page.locator('#middle-panel button[title="Create note"]');
  const waitForNew = await captureNoteIdForNewNoteWait(page);
  await createButton.click();
  await waitForNew();

  const editor = page.locator('.tiptap.ProseMirror');

  // ── Slide 1 ──────────────────────────────────────────────────────────
  // New notes start with an empty H1. Click the h1 element directly so we type
  // into it rather than into a blank paragraph area below it.
  await editor.locator('h1').first().click();
  await editor.type('Slide One');
  await editor.press('Enter'); // Exits H1, creates paragraph

  // Body with bold and italic
  await editor.type('Body with ');
  await page.keyboard.press('Meta+b');
  await editor.type('bold');
  await page.keyboard.press('Meta+b');
  await editor.type(' and ');
  await page.keyboard.press('Meta+i');
  await editor.type('italic');
  await page.keyboard.press('Meta+i');
  await editor.type(' text.');
  await editor.press('Enter');

  // Bullet list
  await editor.type('- First bullet');
  await editor.press('Enter');
  await editor.type('Second bullet');
  await editor.press('Enter');
  await editor.press('Enter'); // Exit list

  // Speaker notes (single-line form)
  await editor.type(':::speaker Notes for slide one :::');
  await editor.press('Enter');

  // ── Slide 2 ──────────────────────────────────────────────────────────
  // Type heading text first, then apply H1 shortcut
  await editor.type('Slide Two');
  await page.keyboard.press('Meta+Alt+1'); // Convert paragraph to H1
  await editor.press('Enter'); // Exits H1

  await editor.type('Second slide body.');
  await editor.press('Enter');
  await editor.type(':::speaker Notes for slide two :::');

  // Wait for auto-save debounce
  await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

  // Extract note ID from selected list item
  const noteId = await page.evaluate(() => {
    const list = document.querySelector('#middle-panel [data-testid="notes-list"]');
    const sel = list?.querySelector<HTMLElement>('[data-testid="note-list-item"].Mui-selected');
    return sel?.getAttribute('data-note-id') ?? '';
  });
  expect(noteId).not.toBe('');

  // Wait until the main-process CRDT has processed all applyUpdate calls and
  // contains both H1 headings. Under load (multiple parallel workers), the
  // applyUpdate queue (which includes disk writes) may not have drained within
  // the debounce period alone.
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const h1Count = await page.evaluate(async (id) => {
      const notes = await (window as any).electronAPI.export.getNotesForExport([id]);
      if (!notes[0]) return 0;
      return (notes[0].content?.content ?? []).filter(
        (n: any) => n.type === 'heading' && (n.attrs?.level === 1 || n.attrs?.level === '1')
      ).length;
    }, noteId);
    if (h1Count >= 2) break;
    await page.waitForTimeout(300);
  }

  return noteId;
}

/**
 * Trigger openPresentation and return [presentationPage, speakerNotesPage].
 *
 * Identifies windows by polling for content unique to each window type:
 * - Presentation window: the slide counter "N / M"
 * - Speaker notes window: the "Current Slide" label
 */
async function openPresentation(
  page: Page,
  app: ElectronApplication,
  noteId: string
): Promise<[Page, Page]> {
  // Pre-load note into crdtManager so the presentation window sees current content.
  // Without this, useNoteSync's cleanup can unload the note before openPresentation
  // fires, causing the presentation window to load stale SQLite data.
  await page.evaluate(async (id) => {
    await (window as any).electronAPI.export.getNotesForExport([id]);
  }, noteId);

  // Fire and forget — pool windows are reconfigured in-place via window:configure IPC
  await page.evaluate(async (id) => {
    await (window as any).electronAPI.window.openPresentation(id);
  }, noteId);

  // Find the presentation window by its unique slide counter data-testid
  const presPage = await waitForWindowWithSelector(app, page, '[data-testid="slide-counter"]');
  expect(presPage, 'Presentation window not found').toBeDefined();

  // Find the speaker notes window by its "Current Slide" label
  const speakerPage = await waitForWindowWithSelector(app, page, 'text=Current Slide');
  expect(speakerPage, 'Speaker notes window not found').toBeDefined();

  return [presPage!, speakerPage!];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.beforeEach(async ({ page }) => {
  await waitForAppReady(page);
});

test.describe('Presentation Mode', () => {
  test('opens a presentation window when openPresentation is called', async ({
    page,
    electronApp,
  }) => {
    const noteId = await createPresentationNote(page);
    const initialCount = electronApp.windows().length;

    await page.evaluate(async (id) => {
      await (window as any).electronAPI.window.openPresentation(id);
    }, noteId);

    // Wait until a new window with the slide counter becomes visible
    const presPage = await waitForWindowWithSelector(
      electronApp,
      page,
      '[data-testid="slide-counter"]',
      15000
    );
    expect(presPage).toBeDefined();
    expect(electronApp.windows().length).toBeGreaterThan(initialCount);
  });

  test('also opens a speaker notes window alongside the presentation', async ({
    page,
    electronApp,
  }) => {
    const noteId = await createPresentationNote(page);

    await page.evaluate(async (id) => {
      await (window as any).electronAPI.window.openPresentation(id);
    }, noteId);

    const speakerPage = await waitForWindowWithSelector(
      electronApp,
      page,
      'text=Current Slide',
      15000
    );
    expect(speakerPage).toBeDefined();
  });

  test('presentation window shows the first slide title', async ({ page, electronApp }) => {
    const noteId = await createPresentationNote(page);
    const [presPage] = await openPresentation(page, electronApp, noteId);

    await expect(presPage.locator('text=Slide One')).toBeVisible({ timeout: 5000 });
  });

  test('presentation window shows the slide counter', async ({ page, electronApp }) => {
    const noteId = await createPresentationNote(page);
    const [presPage] = await openPresentation(page, electronApp, noteId);

    // Two H1 slides → "1 / 2"
    await expect(presPage.locator('text=1 / 2')).toBeVisible({ timeout: 5000 });
  });

  test('arrow key navigation advances to the next slide', async ({ page, electronApp }) => {
    const noteId = await createPresentationNote(page);
    const [presPage] = await openPresentation(page, electronApp, noteId);

    await expect(presPage.locator('text=1 / 2')).toBeVisible({ timeout: 5000 });

    await presPage.keyboard.press('ArrowRight');
    await expect(presPage.locator('text=2 / 2')).toBeVisible({ timeout: 5000 });
    await expect(presPage.locator('text=Slide Two')).toBeVisible({ timeout: 5000 });
  });

  test('arrow key navigation goes back to the previous slide', async ({ page, electronApp }) => {
    const noteId = await createPresentationNote(page);
    const [presPage] = await openPresentation(page, electronApp, noteId);

    await expect(presPage.locator('text=1 / 2')).toBeVisible({ timeout: 5000 });

    await presPage.keyboard.press('ArrowRight');
    await expect(presPage.locator('text=2 / 2')).toBeVisible({ timeout: 5000 });

    await presPage.keyboard.press('ArrowLeft');
    await expect(presPage.locator('text=1 / 2')).toBeVisible({ timeout: 5000 });
    await expect(presPage.locator('text=Slide One')).toBeVisible({ timeout: 5000 });
  });

  test('speaker notes window shows the current slide label', async ({ page, electronApp }) => {
    const noteId = await createPresentationNote(page);
    const [, speakerPage] = await openPresentation(page, electronApp, noteId);

    await expect(speakerPage.locator('text=Current Slide')).toBeVisible({ timeout: 5000 });
    // Use exact match to avoid matching "(no speaker notes)"
    await expect(speakerPage.getByText('Speaker Notes', { exact: true })).toBeVisible({
      timeout: 5000,
    });
  });

  test('speaker notes window shows the slide title', async ({ page, electronApp }) => {
    const noteId = await createPresentationNote(page);
    const [, speakerPage] = await openPresentation(page, electronApp, noteId);

    // The speaker notes window should display the current slide title in the h6 heading
    await expect(speakerPage.getByRole('heading', { name: 'Slide One' })).toBeVisible({
      timeout: 10000,
    });
  });

  test('speaker notes window closes when the presentation window closes', async ({
    page,
    electronApp,
  }) => {
    const noteId = await createPresentationNote(page);
    const initialCount = electronApp.windows().length;

    const [presPage, speakerPage] = await openPresentation(page, electronApp, noteId);

    // Verify both windows are open
    expect(electronApp.windows().length).toBeGreaterThan(initialCount);

    // Close the presentation window and wait for it to close
    const closePromise = presPage.waitForEvent('close', { timeout: 10000 });
    await presPage.evaluate(() => window.close());
    await closePromise;

    // The speaker notes window should also close automatically
    await speakerPage.waitForEvent('close', { timeout: 10000 });

    // Both windows should be gone
    await page.waitForTimeout(500);
    expect(electronApp.windows().length).toBe(initialCount);
  });
});
