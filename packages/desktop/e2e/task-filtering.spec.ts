/**
 * E2E tests for Task/Note filtering in the notes list
 *
 * Tests that tasks are properly separated from notes in the list view
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-task-filter-'));
  console.log('[E2E] Launching Electron with main process at:', mainPath);
  console.log('[E2E] Using fresh userData directory:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  electronApp.on('console', (msg) => {
    console.log('[Electron Console]:', msg.text());
  });

  page = await electronApp.firstWindow();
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
    console.log('[E2E] Cleaned up test userData directory:', testUserDataDir);
  } catch (err) {
    console.error('[E2E] Failed to clean up test userData directory:', err);
  }
});

test.describe('Task/Note Filtering', () => {
  test('tasks should not appear in the notes list, only in tasks section', async () => {
    // Wait for app to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    // Get the SD ID from the app
    const sdId = await page.evaluate(() => {
      return (
        window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
      ).electronAPI.sd
        .list()
        .then((sds: { id: string }[]) => sds[0]?.id);
    });
    expect(sdId).toBeTruthy();
    console.log('[E2E] Using SD:', sdId);

    // Step 1: Create a project
    const project = await page.evaluate(async (sdId: string) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
              }) => Promise<{ id: string; slugPrefix: string }>;
            };
          };
        }
      ).electronAPI.project.create({
        name: 'Test Project',
        slugPrefix: 'test',
        sdId: sdId,
      });
    }, sdId);
    expect(project).toBeTruthy();
    expect(project.id).toBeTruthy();
    console.log('[E2E] Created project:', project.id, 'with slug prefix:', project.slugPrefix);

    // Step 2: Create a task in the project
    const task = await page.evaluate(async (projectId: string) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
              }) => Promise<{ id: string; title: string }>;
            };
          };
        }
      ).electronAPI.task.create({
        projectId: projectId,
        title: 'Test Task Title',
      });
    }, project.id);
    expect(task).toBeTruthy();
    expect(task.id).toBeTruthy();
    console.log('[E2E] Created task:', task.id, 'with title:', task.title);

    // Step 3: Create a regular note
    const noteId = await page.evaluate(async (sdId: string) => {
      const api = window as unknown as {
        electronAPI: {
          note: {
            create: (sdId: string, folderId: string, title: string) => Promise<string>;
            updateTitle: (noteId: string, title: string, contentText?: string) => Promise<void>;
          };
        };
      };
      // Create the note (returns with title "Untitled")
      const noteId = await api.electronAPI.note.create(sdId, '', 'Test Note Title');
      // Update the title to the desired value
      await api.electronAPI.note.updateTitle(noteId, 'Test Note Title', 'Test Note Title');
      return noteId;
    }, sdId);
    expect(noteId).toBeTruthy();
    console.log('[E2E] Created note:', noteId);

    // Give the UI time to update
    await page.waitForTimeout(1000);

    // Step 4: Check the notes list - should show the note but NOT the task
    const notesListPanel = await page.locator('[data-testid="notes-list"]');
    await expect(notesListPanel).toBeVisible();

    // Check that the regular note appears in the notes section
    // Notes are displayed in list items, tasks are in TaskCard components
    const noteItems = await page.locator('[data-testid="notes-list"] li').all();
    console.log('[E2E] Found', noteItems.length, 'note items in list');

    // The test should verify:
    // 1. The regular note appears
    // 2. The task does NOT appear in the notes section (it should only appear in tasks section)

    // Look for items containing "Test Note Title" (the regular note)
    const noteWithTitle = await page
      .locator('[data-testid="notes-list"] li:has-text("Test Note Title")')
      .count();
    console.log('[E2E] Notes with "Test Note Title":', noteWithTitle);

    // Look for items containing "Test Task Title" in the notes section (should be 0)
    // Note: Tasks appear in a separate section, not as list items
    const taskInNotesList = await page
      .locator('[data-testid="notes-list"] li:has-text("Test Task Title")')
      .count();
    console.log('[E2E] Tasks incorrectly shown as notes:', taskInNotesList);

    // Verify: Task should NOT appear in the notes list (as a list item)
    expect(taskInNotesList).toBe(0);

    // Step 5: Check that the task appears in the tasks section
    // First, ensure we can see the filter toggle
    const allButton = await page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    // Look for the task in the tasks section (TaskCard components have a specific structure)
    const taskCards = await page
      .locator('[data-testid="notes-list"]')
      .locator('text=Test Task Title')
      .count();
    console.log('[E2E] Task cards with "Test Task Title":', taskCards);

    // The task should appear somewhere (in the tasks section)
    expect(taskCards).toBeGreaterThan(0);
  });

  test('clicking a task should open the task detail panel, not the note editor', async () => {
    // Wait for app to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    // Get the SD ID
    const sdId = await page.evaluate(() => {
      return (
        window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
      ).electronAPI.sd
        .list()
        .then((sds: { id: string }[]) => sds[0]?.id);
    });

    // Create a project and task
    const project = await page.evaluate(async (sdId: string) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
              }) => Promise<{ id: string }>;
            };
          };
        }
      ).electronAPI.project.create({
        name: 'Test Project 2',
        slugPrefix: 'tst2',
        sdId: sdId,
      });
    }, sdId);

    const task = await page.evaluate(async (projectId: string) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
              }) => Promise<{ id: string; title: string }>;
            };
          };
        }
      ).electronAPI.task.create({
        projectId: projectId,
        title: 'Clickable Task',
      });
    }, project.id);

    // Wait for UI to update
    await page.waitForTimeout(1000);

    // Click the "All" filter to show tasks
    const allButton = await page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    // Click on the task
    const taskCard = await page.locator('text=Clickable Task').first();
    await taskCard.click();
    await page.waitForTimeout(500);

    // Verify: The task detail panel should be visible
    // TaskDetailPanel has specific content like the task slug
    const taskDetailPanel = await page.locator('text=tst2-').first();
    await expect(taskDetailPanel).toBeVisible({ timeout: 5000 });
  });
});
