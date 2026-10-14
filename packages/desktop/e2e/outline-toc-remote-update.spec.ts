/**
 * E2E Tests: Outline TOC refreshes on writes that don't originate in the open editor
 *
 * Regression for GH #36: the outline gutter stayed stale when the note was
 * changed by the CLI (and by any other "remote" Y.Doc update: another window,
 * another instance via sync), because heading extraction was skipped while a
 * remote update was being applied.
 *
 * Covered paths:
 * 1. CLI `note edit` (PATCH /cli/notes/:id content) on the instance showing the note
 * 2. A write made in another window of the same instance
 * 3. A CLI write on a second instance, arriving via cross-instance sync
 */

import { test, expect, type Page } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { cliRequest, getFirstSdId, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';

// See outline-toc.spec.ts: the editor panel needs > 800px for the TOC to show.
const TOC_VISIBLE_VIEWPORT_WIDTH = 1800;

async function createNoteViaCli(
  socketPath: string,
  sdId: string,
  content: string
): Promise<string> {
  const res = await cliRequest(socketPath, 'POST', '/cli/notes', { sdId, content });
  expect(res.statusCode).toBe(200);
  return (res.body as { id: string }).id;
}

async function openNote(window: Page, title: string): Promise<void> {
  await window.setViewportSize({ width: TOC_VISIBLE_VIEWPORT_WIDTH, height: 800 });
  const item = window.locator('[data-testid="note-list-item"]', { hasText: title });
  await expect(item).toBeVisible({ timeout: 30000 });
  await item.click();
  await expect(window.locator('.ProseMirror h1', { hasText: title })).toBeVisible({
    timeout: 15000,
  });
}

function tocItem(window: Page, text: string) {
  return window.locator('[data-testid="outline-toc-item"]', { hasText: text });
}

test.describe('Outline TOC refreshes on remote updates (GH #36)', () => {
  test.setTimeout(180000);

  test('outline updates when the CLI edits the open note', async ({ launchInstance }) => {
    const testId = Date.now().toString();
    const name = `outline-cli-${testId}`;
    const socketPath = getTestSocketPath(name);
    const { window } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });
    const sdId = await getFirstSdId(window);

    const title = `Outline CLI ${testId}`;
    const noteId = await createNoteViaCli(socketPath, sdId, `# ${title}\n\n## Initial Section\n`);
    await openNote(window, title);
    await expect(tocItem(window, 'Initial Section')).toBeVisible({ timeout: 10000 });

    const patch = await cliRequest(socketPath, 'PATCH', `/cli/notes/${noteId}`, {
      content: `# ${title}\n\n## Initial Section\n\n## Added By CLI\n`,
    });
    expect(patch.statusCode).toBe(200);

    // Body updates (sanity: the stale part is only the outline)...
    await expect(window.locator('.ProseMirror h2', { hasText: 'Added By CLI' })).toBeVisible({
      timeout: 15000,
    });
    // ...and so must the outline, with no typing or reopening.
    await expect(tocItem(window, 'Added By CLI')).toBeVisible({ timeout: 10000 });
  });

  test('outline updates when another window of the same instance edits the note', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const name = `outline-win-${testId}`;
    const socketPath = getTestSocketPath(name);
    const inst = await launchInstance({ name, timeout: 60000 });
    const window = inst.window;
    await waitForAppReady(window);
    const sdId = await getFirstSdId(window);

    const title = `Outline Window ${testId}`;
    await createNoteViaCli(socketPath, sdId, `# ${title}\n\n## Initial Section\n`);
    await openNote(window, title);
    await expect(tocItem(window, 'Initial Section')).toBeVisible({ timeout: 10000 });

    // Open the note in a second (minimal) window
    const windowPromise = inst.app.waitForEvent('window', { timeout: 15000 });
    await window.locator('[data-testid="note-list-item"]', { hasText: title }).dblclick();
    const second = await windowPromise;
    await second.waitForLoadState('domcontentloaded');
    const secondEditor = second.locator('.ProseMirror');
    await expect(secondEditor.locator('h1', { hasText: title })).toBeVisible({ timeout: 20000 });

    // Add a heading in the second window
    await secondEditor.locator('h2', { hasText: 'Initial Section' }).click();
    await second.keyboard.press('End');
    await second.keyboard.press('Enter');
    await second.keyboard.type('## Added In Other Window');

    await expect(tocItem(window, 'Added In Other Window')).toBeVisible({ timeout: 10000 });
  });

  test('outline updates when a CLI edit on another instance arrives via sync', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-outline-sync-${testId}-`));
    const name1 = `outline-sync-${testId}-01`;
    const socketPath1 = getTestSocketPath(name1);

    const inst1 = await launchInstance({
      name: name1,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `outline-sync-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });
    const sdId = await getFirstSdId(inst1.window);

    const title = `Outline Sync ${testId}`;
    const noteId = await createNoteViaCli(socketPath1, sdId, `# ${title}\n\n## Initial Section\n`);

    // Instance 2 shows the note (arrives via sync)
    await openNote(inst2.window, title);
    await expect(tocItem(inst2.window, 'Initial Section')).toBeVisible({ timeout: 10000 });

    // Instance 1's CLI edits the note; instance 2 has it open
    const patch = await cliRequest(socketPath1, 'PATCH', `/cli/notes/${noteId}`, {
      content: `# ${title}\n\n## Initial Section\n\n## Added On Other Instance\n`,
    });
    expect(patch.statusCode).toBe(200);

    await expect(
      inst2.window.locator('.ProseMirror h2', { hasText: 'Added On Other Instance' })
    ).toBeVisible({ timeout: 60000 });
    await expect(tocItem(inst2.window, 'Added On Other Instance')).toBeVisible({
      timeout: 10000,
    });
  });
});
