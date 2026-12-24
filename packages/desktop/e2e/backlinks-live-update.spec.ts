/**
 * E2E test for GH #71: backlinks panel doesn't live-update.
 *
 * Regression: an already-open BacklinksPanel for a note did not refresh when a
 * link pointing to that note was added/fixed elsewhere (e.g. fixing a malformed
 * [[T:id|title]] or [[N:id|title]] link in another note's content). The panel
 * only picked up the change after being closed and reopened, because it had no
 * subscription to note/task update events -- it only fetched once on mount.
 *
 * Fix: BacklinksPanel now subscribes to note.onUpdated/task.onUpdated/
 * note.onExternalUpdate and refetches (debounced) when any of them fire.
 *
 * The "elsewhere" edit is made via the CLI content endpoint (PATCH /cli/notes/:id),
 * mirroring outline-toc-remote-update.spec.ts: this is a write that does NOT
 * originate in the open editor, which is exactly the scenario from the bug
 * report (a link fixed in a *different* note than the one whose backlinks
 * panel is open).
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { cliRequest, getFirstSdId, getTestSocketPath } from './cross-machine-sync-helpers';

async function createNoteViaCli(
  socketPath: string,
  sdId: string,
  content: string
): Promise<string> {
  const res = await cliRequest(socketPath, 'POST', '/cli/notes', { sdId, content });
  expect(res.statusCode).toBe(200);
  return (res.body as { id: string }).id;
}

async function openNote(page: Page, title: string): Promise<void> {
  const item = page.locator('[data-testid="note-list-item"]', { hasText: title });
  await expect(item).toBeVisible({ timeout: 15000 });
  await item.click();
  await expect(page.locator('.ProseMirror h1', { hasText: title })).toBeVisible({
    timeout: 15000,
  });
}

/** Send menu:viewBacklinks to every window (there's only the main window here). */
async function triggerViewBacklinks(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('menu:viewBacklinks');
    }
  });
}

test.describe('Backlinks panel live update (GH #71)', () => {
  test('an open backlinks panel shows a link added elsewhere, without reopening', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const name = `backlinks-live-update-${testId}`;
    const socketPath = getTestSocketPath(name);
    const { app, window } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });
    const sdId = await getFirstSdId(window);

    const targetTitle = `Live Update Target ${testId}`;
    const sourceTitle = `Live Update Source ${testId}`;

    const targetId = await createNoteViaCli(socketPath, sdId, `# ${targetTitle}\n`);
    const sourceId = await createNoteViaCli(
      socketPath,
      sdId,
      `# ${sourceTitle}\n\nNo links yet.\n`
    );

    await openNote(window, targetTitle);
    await triggerViewBacklinks(app);

    const backlinksPanel = window.locator('[data-testid="backlinks-panel"]');
    await expect(backlinksPanel.getByText('Backlinks', { exact: true })).toBeVisible({
      timeout: 10000,
    });
    await expect(backlinksPanel.getByText('No other notes link to this note.')).toBeVisible({
      timeout: 10000,
    });

    // Fix/add the link from another note's content via the CLI -- a write that
    // does NOT originate in the open editor. This must NOT require closing and
    // reopening the backlinks panel for the target note to pick it up.
    const patch = await cliRequest(socketPath, 'PATCH', `/cli/notes/${sourceId}`, {
      content: `# ${sourceTitle}\n\nLinks to target: [[N:${targetId}|${targetTitle}]]\n`,
    });
    expect(patch.statusCode).toBe(200);

    await expect(backlinksPanel.getByText(sourceTitle, { exact: true })).toBeVisible({
      timeout: 10000,
    });
    await expect(backlinksPanel.getByText('No other notes link to this note.')).not.toBeVisible();
  });
});
