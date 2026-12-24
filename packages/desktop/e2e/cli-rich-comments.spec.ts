/**
 * E2E tests for rich-text comments posted through the CLI (GH #53)
 *
 * A comment added with `note comments add` (markdown, or ProseMirror JSON with
 * --format prosemirror) is stored as contentJson and must render with its
 * formatting in the comment panel, with unsafe links neutralised.
 */

import { test, expect, type ElectronApplication } from './fixtures';
import { join, resolve } from 'path';
import { writeFileSync, readdirSync, readFileSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir, homedir } from 'os';
import { execSync } from 'child_process';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

const cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

let testCwd: string;

test.beforeEach(async ({ page }) => {
  testCwd = mkdtempSync(join(tmpdir(), 'notecove-cli-comments-cwd-'));

  await page.waitForSelector('body', { timeout: 10000 });
  await waitForEditorReady(page, { timeout: 15000 });
  await page.waitForTimeout(3000);
});

test.afterEach(async () => {
  try {
    rmSync(testCwd, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test directories:', err);
  }
});

function runCLI(args: string): string {
  try {
    return execSync(`node "${cliPath}" ${args}`, {
      cwd: testCwd,
      encoding: 'utf-8',
      env: { ...process.env, NODE_ENV: 'test' },
    });
  } catch (error: any) {
    console.error('[CLI Error]:', error.message);
    if (error.stdout) console.error('[CLI stdout]:', error.stdout);
    if (error.stderr) console.error('[CLI stderr]:', error.stderr);
    throw error;
  }
}

function runCLIJSON(args: string): any {
  const output = runCLI(`${args} --json`);
  return JSON.parse(output);
}

function findInstanceByPid(pid: number): { profileId: string; instanceId: string } | null {
  const registryDir = join(homedir(), 'Library', 'Application Support', 'Notecove', 'instances');
  try {
    const files = readdirSync(registryDir);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const content = readFileSync(join(registryDir, file), 'utf-8');
        const info = JSON.parse(content);
        if (info.pid === pid) {
          return { profileId: info.profileId, instanceId: info.instanceId };
        }
      } catch {
        // Skip invalid files
      }
    }
  } catch {
    // Registry dir doesn't exist yet
  }
  return null;
}

async function initCLI(electronApp: ElectronApplication) {
  const electronPid = electronApp.process().pid;

  let profileId: string | undefined;
  for (let i = 0; i < 10; i++) {
    const instance = findInstanceByPid(electronPid);
    if (instance) {
      profileId = instance.profileId;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  if (!profileId) {
    throw new Error(`Failed to find instance with PID ${electronPid} in registry`);
  }

  writeFileSync(
    join(testCwd, '.notecove'),
    JSON.stringify({
      version: 2,
      profileId: profileId,
      scope: {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'all' },
      },
      sharedSecret: 'test-secret',
    })
  );

  for (let i = 0; i < 10; i++) {
    try {
      execSync(`node "${cliPath}" debug`, {
        cwd: testCwd,
        encoding: 'utf-8',
        env: { ...process.env, NODE_ENV: 'test' },
        timeout: 5000,
      });
      break;
    } catch {
      if (i === 9) {
        throw new Error('CLI server failed to start after 10 attempts');
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function openNoteWithCommentPanel(page: import('@playwright/test').Page, text: string) {
  // Make the active note and open the comment panel via a normal anchored comment
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type(text);
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Meta+Alt+m');
  const composer = page.getByRole('textbox', { name: 'Edit comment' });
  await composer.waitFor({ state: 'visible', timeout: 5000 });
  await composer.click();
  await page.keyboard.type('anchor comment');
  await page.locator('button:has-text("Save")').first().click();
  await expect(page.locator('[data-testid="comment-thread"]').first()).toBeVisible({
    timeout: 5000,
  });
}

function findNoteId(): string {
  const notes = runCLIJSON('note list');
  const list = Array.isArray(notes) ? notes : (notes.notes ?? []);
  if (list.length === 0) throw new Error(`no notes: ${JSON.stringify(notes).slice(0, 300)}`);
  return list[0].id;
}

test.describe('CLI rich-text comments render in the comment panel', () => {
  test('markdown comment renders with formatting, lists and safe links', async ({
    electronApp,
    page,
  }) => {
    await initCLI(electronApp);
    const marker = `richmarker${Date.now()}`;
    await openNoteWithCommentPanel(page, marker);
    const noteId = findNoteId();

    runCLIJSON(
      `note comments add ${noteId} "**bold words** and a [link](https://example.com)\n\n- first item\n- second item" --user "Rich Tester"`
    );

    const panel = page.locator('[data-testid="comment-thread"]').filter({ hasText: 'bold words' });
    await expect(panel).toBeVisible({ timeout: 10000 });
    await expect(panel.locator('strong')).toHaveText('bold words');
    await expect(panel.locator('a')).toHaveText('link');
    await expect(panel.getByRole('listitem')).toHaveCount(2);

    // Default CLI output stays markdown; contentJson only on request
    const defaultList = runCLIJSON(`note comments list ${noteId}`);
    const richThread = defaultList.find((t: any) => t.content.includes('bold words'));
    expect(richThread.content).toContain('**bold words**');
    expect(richThread.contentJson).toBeUndefined();
    const withJson = runCLIJSON(`note comments list ${noteId} --fields contentJson`);
    expect(withJson.find((t: any) => t.id === richThread.id).contentJson).toContain('"doc"');
  });

  test('ProseMirror comment drops unsafe links and shows replies', async ({
    electronApp,
    page,
  }) => {
    await initCLI(electronApp);
    const marker = `pmmarker${Date.now()}`;
    await openNoteWithCommentPanel(page, marker);
    const noteId = findNoteId();

    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'evil link',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    };
    const added = runCLIJSON(
      `note comments add ${noteId} '${JSON.stringify(doc)}' --format prosemirror --user "PM Tester"`
    );
    runCLIJSON(
      `note comments reply ${noteId} ${added.threadId} "reply with *emphasis*" --user "PM Tester"`
    );

    const thread = page.locator('[data-testid="comment-thread"]').filter({ hasText: 'evil link' });
    await expect(thread).toBeVisible({ timeout: 10000 });
    await expect(thread.locator('a')).toHaveCount(0);
    await expect(thread.locator('em')).toHaveText('emphasis', { timeout: 10000 });
  });
});
