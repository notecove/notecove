/**
 * E2E tests for CLI note comments operations
 *
 * Tests that note comments can be created, listed, and replied to via CLI,
 * exercising the full stack: CLI → HTTP → CLI Server → CRDT → Database.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'fs';
import { tmpdir, homedir } from 'os';
import { execSync } from 'child_process';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let testCwd: string;
let cliPath: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-cli-comments-e2e-'));
  testCwd = mkdtempSync(join(tmpdir(), 'notecove-cli-comments-cwd-'));

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();
  await page.waitForSelector('body', { timeout: 10000 });
  await page.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 15000 });
  await page.waitForTimeout(3000);
}, 60000);

test.afterEach(async () => {
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch (err) {
    console.error('[E2E] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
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

async function initCLI() {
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

test.describe('CLI Note Comments', () => {
  test('should add a comment to a note and list it', async () => {
    await initCLI();

    // Create a note
    const noteResult = runCLIJSON('note create --content "# Test Note\\n\\nSome content"');
    const noteId = noteResult.id;
    expect(noteId).toBeTruthy();

    // Add a comment
    const addResult = runCLIJSON(`note comments add ${noteId} "This is a test comment"`);
    expect(addResult.success).toBe(true);
    expect(addResult.threadId).toBeTruthy();
    const threadId = addResult.threadId;

    // List comments
    const comments = runCLIJSON(`note comments list ${noteId}`);
    expect(comments).toHaveLength(1);
    expect(comments[0].id).toBe(threadId);
    expect(comments[0].content).toBe('This is a test comment');
    expect(comments[0].replies).toHaveLength(0);
  });

  test('should reply to a note comment', async () => {
    await initCLI();

    // Create a note
    const noteResult = runCLIJSON('note create --content "# Reply Test\\n\\nContent"');
    const noteId = noteResult.id;

    // Add a comment
    const addResult = runCLIJSON(`note comments add ${noteId} "Original comment"`);
    const threadId = addResult.threadId;

    // Reply to the comment
    const replyResult = runCLIJSON(`note comments reply ${noteId} ${threadId} "This is a reply"`);
    expect(replyResult.success).toBe(true);
    expect(replyResult.replyId).toBeTruthy();

    // List comments and verify reply is included
    const comments = runCLIJSON(`note comments list ${noteId}`);
    expect(comments).toHaveLength(1);
    expect(comments[0].replies).toHaveLength(1);
    expect(comments[0].replies[0].content).toBe('This is a reply');
  });

  test('should handle multiple comments on same note', async () => {
    await initCLI();

    // Create a note
    const noteResult = runCLIJSON('note create --content "# Multi-Comment Test"');
    const noteId = noteResult.id;

    // Add multiple comments
    runCLIJSON(`note comments add ${noteId} "First comment"`);
    runCLIJSON(`note comments add ${noteId} "Second comment"`);
    runCLIJSON(`note comments add ${noteId} "Third comment"`);

    // List and verify all three
    const comments = runCLIJSON(`note comments list ${noteId}`);
    expect(comments).toHaveLength(3);

    const contents = comments.map((c: any) => c.content);
    expect(contents).toContain('First comment');
    expect(contents).toContain('Second comment');
    expect(contents).toContain('Third comment');
  });

  test('should show comments in note show --json output', async () => {
    await initCLI();

    // Create a note
    const noteResult = runCLIJSON('note create --content "# Comments in Show"');
    const noteId = noteResult.id;

    // Add a comment
    runCLIJSON(`note comments add ${noteId} "Visible in show"`);

    // Get note with --json and verify comments are present in contentJson
    const noteShow = runCLIJSON(`note show ${noteId}`);
    expect(noteShow.contentJson).toBeDefined();
    expect(noteShow.contentJson.comments).toBeDefined();
  });
});
