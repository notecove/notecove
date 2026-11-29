/**
 * E2E test for gh#106 / Phase 4.6/4.7: comments could previously only accept
 * images, never other file types. CommentEditor.tsx had no 'Attach file'
 * toolbar button (only 'Image'), and window.electronAPI.attachment.addFile
 * was never referenced in CommentEditor.tsx at all -- a missing feature, not
 * an intentional restriction (compare useEditorImages.ts's generic-file-
 * attachment branch for the note/task body editor).
 *
 * Non-image files can't be exercised via a synthetic DOM drop event the way
 * images can: the production code resolves a dropped/picked file's real
 * filesystem path via webUtils.getPathForFile, which only returns a path for
 * a File backed by an actual OS file (e.g. a native Finder drag or the
 * Electron file picker) -- a File constructed from a Blob in page.evaluate
 * has no such path. So this test drives the 'Attach file' toolbar button
 * with the native picker dialog mocked, the same pattern markdown-import.spec.ts
 * uses for its own file picker.
 */

import { test, expect } from './fixtures';
import { join, resolve } from 'path';
import { writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import { selectTaskInMainWindow } from './utils/image-drop-test-helpers';
import { runCLIJSON, initCLI } from './utils/cli-test-helpers';

const cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

let testCwd: string;
let testFilesDir: string;

test.beforeEach(async ({ page }) => {
  testCwd = mkdtempSync(join(tmpdir(), 'notecove-comment-file-attach-cwd-'));
  testFilesDir = join(testCwd, 'files');
  mkdirSync(testFilesDir, { recursive: true });

  await page.waitForSelector('body', { timeout: 10000 });
  await waitForEditorReady(page, { timeout: 15000 });
  // CLI server needs extra time to bind its socket after the UI loads
  await page.waitForTimeout(3000);
});

test.afterEach(async () => {
  try {
    rmSync(testCwd, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test directories:', err);
  }
});

// ── Test ─────────────────────────────────────────────────────────────────────

test.describe('Comment generic file attachments (gh#106)', () => {
  test('attaching a non-image file to a task comment via the toolbar stores it as a task attachment', async ({
    page,
    electronApp,
  }) => {
    await initCLI(electronApp, cliPath, testCwd);

    const sdId = await getFirstSdId(page);
    const project = await createProject(page, sdId, 'Comment File Attach Project', 'cfa');
    const task = await createTask(page, project.id, 'Task For Comment File Attachment');

    const filePath = join(testFilesDir, 'notes.txt');
    writeFileSync(filePath, 'Some attached file text');

    // Mock the native file picker dialog to return our test file, the same
    // pattern markdown-import.spec.ts uses.
    await electronApp.evaluate(
      ({ dialog }, { filePath: p }) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
      },
      { filePath }
    );

    await selectTaskInMainWindow(page, task.title);

    const composerSelector = '#right-panel [aria-label="Add a comment"]';
    const composer = page.locator(composerSelector);
    await expect(composer).toBeVisible({ timeout: 5000 });
    await composer.click();
    await page.keyboard.type('Comment with an attached file');

    await page
      .getByTestId('task-comments-section-anchor')
      .getByRole('button', { name: 'Attach file' })
      .click();

    await expect(composer.locator('.notecove-file').first()).toBeAttached({
      timeout: 5000,
    });

    await page.locator('#right-panel').getByRole('button', { name: 'Comment' }).click();
    await expect(page.locator('#right-panel').getByText(/Discussion \(1\)/)).toBeVisible({
      timeout: 5000,
    });

    const result = runCLIJSON(cliPath, testCwd, `task attachments ${task.id}`);
    expect(result.attachments.length).toBe(1);
    expect(result.attachments[0].filename).toBe('notes.txt');
    expect(result.attachments[0].mimeType).toBe('text/plain');
  });
});
