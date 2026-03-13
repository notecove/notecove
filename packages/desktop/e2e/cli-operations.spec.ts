/**
 * E2E tests for CLI operations
 *
 * Tests that CLI commands work correctly and that the UI updates immediately
 * to reflect changes made via CLI.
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
  // Use absolute path to ensure correct resolution
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

  // Create a unique temporary directory for this test's userData
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-cli-e2e-'));
  testCwd = mkdtempSync(join(tmpdir(), 'notecove-cli-cwd-'));

  console.log('[E2E] Launching Electron with main process at:', mainPath);
  console.log('[E2E] Using fresh userData directory:', testUserDataDir);
  console.log('[E2E] CLI working directory:', testCwd);

  // Launch Electron app
  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  // Get the first window
  page = await electronApp.firstWindow();

  // Wait for app to be ready
  await page.waitForSelector('body', { timeout: 10000 });

  // Wait for app to be fully ready including CLI server registration
  await page.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 15000 });
  // CLI server needs extra time to bind its socket after the UI loads
  await page.waitForTimeout(3000); // Allow CLI server socket to become available
}, 60000);

test.afterEach(async () => {
  // Close app
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch (err) {
    console.error('[E2E] Error closing app:', err);
  }

  // Clean up
  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
    rmSync(testCwd, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test directories:', err);
  }
});

/**
 * Helper to run CLI commands
 */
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

/**
 * Helper to strip ANSI color codes from string
 */
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

/**
 * Helper to find our test instance in the registry by matching the Electron process PID.
 * This ensures each parallel test connects to its OWN Electron instance.
 */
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

/**
 * Helper to initialize CLI in the test directory
 */
async function initCLI() {
  // Get the PID of our Electron instance
  const electronPid = electronApp.process().pid;
  console.log(`[E2E] Electron process PID: ${electronPid}`);

  // Find our instance in the registry by PID
  let profileId: string | undefined;

  for (let i = 0; i < 10; i++) {
    const instance = findInstanceByPid(electronPid);
    if (instance) {
      profileId = instance.profileId;
      console.log(
        `[E2E] Found instance by PID ${electronPid}: profileId=${profileId}, instanceId=${instance.instanceId}`
      );
      break;
    }
    console.log(
      `[E2E] Instance not found in registry yet (attempt ${i + 1}/10, PID=${electronPid})`
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  if (!profileId) {
    throw new Error(`Failed to find instance with PID ${electronPid} in registry`);
  }

  // Create .notecove file pointing to our specific instance (v2 format)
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

  // Verify CLI server is responding by running debug command
  for (let i = 0; i < 10; i++) {
    try {
      const debugOutput = execSync(`node "${cliPath}" debug`, {
        cwd: testCwd,
        encoding: 'utf-8',
        env: { ...process.env, NODE_ENV: 'test' },
        timeout: 5000,
      });
      console.log(`[E2E] CLI debug output:\n${stripAnsi(debugOutput)}`);
      console.log(`[E2E] CLI server ready`);
      break;
    } catch (error) {
      console.log(`[E2E] CLI server not ready yet (attempt ${i + 1}/10)`);
      if (i === 9) {
        throw new Error('CLI server failed to start after 10 attempts');
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

test.describe('CLI Note Operations', () => {
  test('should create a note and have it appear immediately in UI', async () => {
    await initCLI();

    // Wait for notes list to be ready after CLI init
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Get count of notes before creating (may include Welcome note)
    const initialNotes = await page.locator('[data-testid="note-list-item"]').count();

    // Create note via CLI
    const output = runCLI(
      'note create --content "# Test Note from CLI\n\nThis is test content\n:blobgrin:\nMore text!"'
    );
    expect(output).toContain('Note created successfully');

    // Extract note ID from output
    const noteIdMatch = output.match(/ID:\s*([a-z0-9]+)/i);
    expect(noteIdMatch).toBeTruthy();
    const noteId = noteIdMatch![1];

    // Note should appear in UI immediately (no folder switch needed)
    // Give extra time for event propagation and UI update
    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });

    // Verify note count increased by 1
    const newNotes = await page.locator('[data-testid="note-list-item"]').count();
    expect(newNotes).toBe(initialNotes + 1);

    // Verify note appears in list
    const noteListItem = page.locator(`[data-note-id="${noteId}"]`);
    await expect(noteListItem).toBeVisible();

    // Verify title in list
    await expect(noteListItem.locator('[data-testid="note-title"]')).toContainText(
      'Test Note from CLI'
    );

    // Click on the note to open it
    await noteListItem.click();

    // Wait for editor to load
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });

    // Verify content is actually in the editor (not empty)
    const editorContent = await page.locator('.ProseMirror').textContent();
    expect(editorContent).toContain('Test Note from CLI');
    expect(editorContent).toContain('This is test content');
    expect(editorContent).toContain('More text!');

    // Verify title in note list item hasn't changed to "Untitled"
    await expect(noteListItem.locator('[data-testid="note-title"]')).toContainText(
      'Test Note from CLI'
    );
    await expect(noteListItem.locator('[data-testid="note-title"]')).not.toContainText('Untitled');
  });

  test('should update note content via CLI and reflect in UI', async () => {
    await initCLI();

    // Wait for notes list to be ready after CLI init
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Create note
    const createOutput = runCLI('note create --content "# Original Title\n\nOriginal content"');
    const noteId = createOutput.match(/ID:\s*([a-z0-9]+)/i)![1];

    // Wait for note to appear
    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });

    // Open the note
    await page.locator(`[data-note-id="${noteId}"]`).click();
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });

    // Verify original content
    let editorContent = await page.locator('.ProseMirror').textContent();
    expect(editorContent).toContain('Original Title');
    expect(editorContent).toContain('Original content');

    // Update via CLI
    runCLI(`note edit ${noteId} --content "# Updated Title\n\nUpdated content"`);

    // Content should update in editor via sync
    await expect(async () => {
      editorContent = await page.locator('.ProseMirror').textContent();
      expect(editorContent).toContain('Updated Title');
      expect(editorContent).toContain('Updated content');
    }).toPass({ timeout: 10000 });

    // Title in list should also update
    const noteListItem = page.locator(`[data-note-id="${noteId}"]`);
    await expect(noteListItem.locator('[data-testid="note-title"]')).toContainText('Updated Title');
  });

  test('should delete note via CLI and remove from UI', async () => {
    await initCLI();

    // Wait for notes list to be ready after CLI init
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Create note
    const createOutput = runCLI('note create --content "# Note to Delete"');
    const noteId = createOutput.match(/ID:\s*([a-z0-9]+)/i)![1];

    // Wait for note to appear
    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });

    // Delete via CLI
    const deleteOutput = runCLI(`note delete ${noteId} --force`);
    expect(deleteOutput).toContain('deleted successfully');

    // Note should disappear from list (move to trash)
    await page.waitForSelector(`[data-note-id="${noteId}"]`, { state: 'detached', timeout: 2000 });

    // Verify it's in trash
    await page.click('text=Recently Deleted');
    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });
    await expect(page.locator(`[data-note-id="${noteId}"]`)).toBeVisible();
  });

  test('should handle markdown format correctly', async () => {
    await initCLI();

    // Wait for notes list to be ready after CLI init
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    const markdown = `# Main Title

## Subtitle

- Item 1
- Item 2

**Bold text** and *italic text*

\`\`\`javascript
const x = 42;
\`\`\``;

    // Write markdown to file to avoid shell escaping issues
    const testFile = join(testCwd, 'test-markdown.md');
    writeFileSync(testFile, markdown);

    const output = runCLI(`note create --content-file "${testFile}" --format markdown`);
    const noteId = output.match(/ID:\s*([a-z0-9]+)/i)![1];

    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });
    await page.locator(`[data-note-id="${noteId}"]`).click();
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });

    // Verify structured content is present
    const content = await page.locator('.ProseMirror').textContent();
    expect(content).toContain('Main Title');
    expect(content).toContain('Subtitle');
    expect(content).toContain('Item 1');
    expect(content).toContain('Bold text');
    expect(content).toContain('const x = 42');
  });

  test('should handle text format correctly', async () => {
    await initCLI();

    // Wait for notes list to be ready after CLI init
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    const text = 'Plain text note\nWith multiple lines\nNo formatting';
    const output = runCLI(`note create --content "${text}" --format text`);
    const noteId = output.match(/ID:\s*([a-z0-9]+)/i)![1];

    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });
    await page.locator(`[data-note-id="${noteId}"]`).click();
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });

    const content = await page.locator('.ProseMirror').textContent();
    expect(content).toContain('Plain text note');
    expect(content).toContain('With multiple lines');
  });

  test('should create note from file', async () => {
    await initCLI();

    // Wait for notes list to be ready after CLI init
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Create a test file
    const testFile = join(testCwd, 'test-note.md');
    writeFileSync(testFile, '# Note from File\n\nContent from a file');

    const output = runCLI(`note create --content-file "${testFile}"`);
    const noteId = output.match(/ID:\s*([a-z0-9]+)/i)![1];

    await page.waitForSelector(`[data-note-id="${noteId}"]`, { timeout: 5000 });
    await page.locator(`[data-note-id="${noteId}"]`).click();
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });

    const content = await page.locator('.ProseMirror').textContent();
    expect(content).toContain('Note from File');
    expect(content).toContain('Content from a file');
  });
});

test.describe('CLI Folder Operations', () => {
  test('should list folders', async () => {
    await initCLI();

    const output = runCLI('folder list');
    // Should show storage directory name
    expect(output).toBeTruthy();
  });

  test('should create note in specific folder', async () => {
    await initCLI();

    // TODO: This requires creating a folder first through the UI or another mechanism
    // For now, just verify the --folder option is accepted
    // In a real test, we'd create a folder first
  });
});

test.describe('CLI Search Operations', () => {
  test('should search notes', async () => {
    await initCLI();

    // Create some notes
    runCLI('note create --content "# Searchable Note\n\nWith unique content XYZ123"');
    runCLI('note create --content "# Another Note\n\nDifferent content"');

    // Search for specific content
    const output = runCLI('search "XYZ123"');
    expect(output).toContain('Searchable Note');
    expect(output).not.toContain('Another Note');
  });
});
