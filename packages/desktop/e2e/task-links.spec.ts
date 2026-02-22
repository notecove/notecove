/**
 * E2E Tests for Task Links
 *
 * Tests task link syntax [[T:taskId|Title]], rendering, autocomplete,
 * preview popup, and navigation.
 */

import { test, expect, type Page, type ElectronApplication } from '@playwright/test';
import { _electron as electron } from 'playwright';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { getFirstSdId } from './utils/sd-helpers';

// Tests share an Electron instance via beforeAll, so they must run serially
test.describe.configure({ mode: 'serial' });

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let sdId: string;
let projectId: string;
let projectSlugPrefix: string;

test.beforeAll(async () => {
  // Create unique temp directory for this test
  testUserDataDir = path.join(
    os.tmpdir(),
    `notecove-e2e-task-links-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  );
  await fs.mkdir(testUserDataDir, { recursive: true });
  console.log('[E2E Task Links] Launching Electron with userData at:', testUserDataDir);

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
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1000); // Wait for app initialization

  // Get the SD ID for use in all tests
  sdId = await getFirstSdId(page);

  // Create a project for testing
  const project = await page.evaluate(async (id) => {
    const newProject = await window.electronAPI.project.create({
      sdId: id,
      name: 'Test Project',
      slugPrefix: 'TEST',
    });
    return newProject;
  }, sdId);

  projectId = project.id;
  projectSlugPrefix = project.slugPrefix;
  console.log('[E2E Task Links] Created project:', projectSlugPrefix);
});

test.afterAll(async () => {
  if (electronApp) {
    await electronApp.close();
  }

  // Clean up test userData directory
  try {
    await fs.rm(testUserDataDir, { recursive: true, force: true });
    console.log('[E2E Task Links] Cleaned up test userData directory');
  } catch (err) {
    console.error('[E2E Task Links] Failed to clean up test userData directory:', err);
  }
});

// Clean up notes and tasks before each test to ensure test isolation
test.beforeEach(async () => {
  await page.evaluate(
    async ({ sdId: id, projectId: pid }) => {
      // Clean up notes
      const notes = await window.electronAPI.note.list(id);
      for (const note of notes) {
        await window.electronAPI.note.delete(note.id);
      }
      // Clean up tasks (must soft-delete before permanent delete)
      const tasks = await window.electronAPI.task.listByProject(pid);
      for (const task of tasks) {
        await window.electronAPI.task.delete(task.id);
        await window.electronAPI.task.permanentDelete(task.id);
      }
    },
    { sdId, projectId }
  );
  await page.waitForTimeout(300); // Allow UI to update
});

test.describe('Task Links - Basic Rendering', () => {
  test('should render task link as styled chip', async () => {
    // Create a task first
    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'Test Task for Rendering',
        });
        return newTask;
      },
      { projectId }
    );

    const taskSlug = `${projectSlugPrefix}-${task.id.substring(0, 3)}`;

    // Create a note with a task link
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Link to task: [[T:${task.id}|Test Task for Rendering]]`);
    await page.waitForTimeout(2000); // Wait for decoration to apply and task data to load

    // Check that link has the 'task-link' class
    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible();

    // Verify the chip shows task info (slug, state, title)
    const linkText = await linkElement.textContent();
    expect(linkText).toContain(projectSlugPrefix);
    expect(linkText).toContain('Test Task for Rendering');
  });

  test('should show broken link styling for deleted task', async () => {
    // Create and immediately delete a task
    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'To Be Deleted',
        });
        await window.electronAPI.task.delete(newTask.id);
        await window.electronAPI.task.permanentDelete(newTask.id);
        return newTask;
      },
      { projectId }
    );

    const taskSlug = `${projectSlugPrefix}-${task.id.substring(0, 3)}`;

    // Create a note with a link to the deleted task
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Broken link: [[T:${task.id}|To Be Deleted]]`);
    await page.waitForTimeout(2000); // Wait for decoration to apply

    // Check that link has the 'task-link-broken' class
    const brokenLinkElement = page.locator('.ProseMirror .task-link-broken');
    await expect(brokenLinkElement).toBeVisible();

    // Verify it shows "(deleted)"
    const linkText = await brokenLinkElement.textContent();
    expect(linkText).toContain('(deleted)');
  });
});

test.describe('Task Links - Autocomplete', () => {
  test('should show autocomplete when typing [[T:', async () => {
    // Create a task first
    await page.evaluate(
      async ({ projectId: pid }) => {
        await window.electronAPI.task.create({
          projectId: pid,
          title: 'Autocomplete Target Task',
        });
      },
      { projectId }
    );
    await page.waitForTimeout(500);

    // Create a new note and test autocomplete
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    const paragraph = editor.locator('p').first();
    await paragraph.click();
    await page.waitForTimeout(300);

    // Type prefix to avoid heading, then [[T:Auto to trigger autocomplete
    await page.keyboard.type('Test ');
    await page.waitForTimeout(200);

    // Type [[T: and query character by character
    for (const char of '[[T:Auto') {
      await page.keyboard.type(char);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(2000); // Give autocomplete time to appear

    // Verify that the target task appears in autocomplete suggestions
    const targetTaskItem = page
      .locator('[role="tooltip"], .MuiPaper-root')
      .getByText('Autocomplete Target Task', { exact: false })
      .first();

    await expect(targetTaskItem).toBeVisible({ timeout: 5000 });
  });

  test('should insert task link when autocomplete suggestion is selected', async () => {
    // Create a task
    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'Insert Me Task',
        });
        return newTask;
      },
      { projectId }
    );
    await page.waitForTimeout(500);

    // Create new note and use autocomplete
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    const paragraph = editor.locator('p').first();
    await paragraph.click();
    await page.waitForTimeout(300);

    // Type prefix then [[T: with query character by character
    await page.keyboard.type('Test ');
    await page.waitForTimeout(200);
    for (const char of '[[T:Insert') {
      await page.keyboard.type(char);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(2000);

    // Wait for autocomplete suggestion
    const insertMeItem = page
      .locator('[role="tooltip"], .MuiPaper-root')
      .getByText('Insert Me Task', { exact: false })
      .first();
    await expect(insertMeItem).toBeVisible({ timeout: 5000 });

    // Press Enter to select
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);

    // The task link chip should be visible
    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible();

    // Verify the chip shows the task title
    const linkText = await linkElement.textContent();
    expect(linkText).toContain('Insert Me Task');
  });

  test('should close autocomplete on Escape', async () => {
    // Create a task
    await page.evaluate(
      async ({ projectId: pid }) => {
        await window.electronAPI.task.create({
          projectId: pid,
          title: 'Escape Test Task',
        });
      },
      { projectId }
    );
    await page.waitForTimeout(500);

    // Create new note
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    const paragraph = editor.locator('p').first();
    await paragraph.click();
    await page.waitForTimeout(300);

    // Type [[T:Escape
    await page.keyboard.type('Test ');
    await page.waitForTimeout(200);
    for (const char of '[[T:Escape') {
      await page.keyboard.type(char);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(2000);

    // Wait for autocomplete suggestion to appear
    const escapeTestItem = page
      .locator('[role="tooltip"], .MuiPaper-root')
      .getByText('Escape Test Task', { exact: false })
      .first();
    await expect(escapeTestItem).toBeVisible({ timeout: 5000 });

    // Press Escape to close
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Autocomplete suggestion should be hidden
    await expect(escapeTestItem).not.toBeVisible();
  });
});

test.describe('Task Links - Preview Popup', () => {
  test('should show preview popup on click', async () => {
    // Create a task
    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'Preview Test Task',
        });
        return newTask;
      },
      { projectId }
    );

    const taskSlug = `${projectSlugPrefix}-${task.id.substring(0, 3)}`;

    // Create a note with a task link
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Click me: [[T:${task.id}|Preview Test Task]]`);
    await page.waitForTimeout(2000);

    // Click the task link chip
    const linkElement = page.locator('.ProseMirror .task-link');
    await linkElement.click();
    await page.waitForTimeout(500);

    // Preview popup should appear with "Open Task" button
    const openTaskButton = page.getByRole('button', { name: /Open Task/i });
    await expect(openTaskButton).toBeVisible({ timeout: 5000 });
  });

  test('should close preview popup on Escape', async () => {
    // Create a task
    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'Escape Popup Task',
        });
        return newTask;
      },
      { projectId }
    );

    const taskSlug = `${projectSlugPrefix}-${task.id.substring(0, 3)}`;

    // Create a note with a task link
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Press Escape: [[T:${task.id}|Escape Popup Task]]`);
    await page.waitForTimeout(2000);

    // Click the task link chip
    const linkElement = page.locator('.ProseMirror .task-link');
    await linkElement.click();
    await page.waitForTimeout(500);

    // Preview popup should appear
    const openTaskButton = page.getByRole('button', { name: /Open Task/i });
    await expect(openTaskButton).toBeVisible({ timeout: 5000 });

    // Press Escape
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Preview should be hidden
    await expect(openTaskButton).not.toBeVisible();
  });
});

test.describe('Task Links - Live Updates', () => {
  test('should update chip when task state changes', async () => {
    // Create a task
    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'State Change Task',
        });
        return newTask;
      },
      { projectId }
    );

    const taskSlug = `${projectSlugPrefix}-${task.id.substring(0, 3)}`;

    // Create a note with a task link
    await page.click('button[title="Create note"]');
    await page.waitForTimeout(500);

    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type(`Watch me change: [[T:${task.id}|State Change Task]]`);
    await page.waitForTimeout(2000);

    // Verify initial state is "To Do"
    const linkElement = page.locator('.ProseMirror .task-link');
    let linkText = await linkElement.textContent();
    expect(linkText).toContain('To Do');

    // Get the "Done" state ID and update the task
    await page.evaluate(
      async ({ taskId, projectId: pid }) => {
        const states = await window.electronAPI.project.getStates(pid);
        const doneState = states.find((s: { isTerminal: boolean }) => s.isTerminal);
        if (!doneState) {
          throw new Error(`No terminal state found among: ${JSON.stringify(states)}`);
        }
        await window.electronAPI.task.updateState(taskId, doneState.id);
      },
      { taskId: task.id, projectId }
    );

    // Wait for chip to update with the new state
    await expect(linkElement).toContainText('Done', { timeout: 5000 });
  });
});
