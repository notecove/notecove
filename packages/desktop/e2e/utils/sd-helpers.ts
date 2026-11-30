/**
 * SD Helper Functions for E2E Tests
 *
 * Provides utilities for dynamically getting SD IDs and constructing
 * data-testid selectors for folder tree nodes.
 *
 * Background: Test SDs are created with dynamic IDs like 'test-sd-1735689123456',
 * NOT 'default'. Tests must use these helpers to get the actual SD ID.
 */

import type { Page } from '../fixtures';

/**
 * Get the first/active SD ID from the running app.
 * This should be called after the app is fully loaded.
 *
 * @param page - Playwright Page object
 * @returns The ID of the first SD
 * @throws Error if no SDs are found
 */
export async function getFirstSdId(page: Page): Promise<string> {
  const sdId = await page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    if (sds.length === 0) {
      throw new Error('[sd-helpers] No SDs found in app');
    }
    return sds[0].id;
  });
  console.log(`[sd-helpers] Got first SD ID: ${sdId}`);
  return sdId;
}

/**
 * Get all SD IDs from the running app.
 *
 * @param page - Playwright Page object
 * @returns Array of SD IDs
 */
export async function getAllSdIds(page: Page): Promise<string[]> {
  const sdIds = await page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    return sds.map((sd: { id: string }) => sd.id);
  });
  console.log(`[sd-helpers] Got ${sdIds.length} SD IDs:`, sdIds);
  return sdIds;
}

/**
 * Create a project and a task inside it, for tests that need a task to select/print/interact
 * with but don't care about project setup otherwise. Replaces the repeated
 * sd.list() -> project.create() -> task.create() sequence duplicated across several e2e specs
 * (hotkey-audit.spec.ts, print-preview.spec.ts, a11y-audit.spec.ts).
 *
 * @param page - Playwright Page object
 * @param options.projectName - Project display name
 * @param options.slugPrefix - Project slug prefix (keep short + unique per test)
 * @param options.taskTitle - Title for the created task
 */
export async function createTestProjectWithTask(
  page: Page,
  options: { projectName: string; slugPrefix: string; taskTitle: string }
): Promise<{ project: { id: string }; task: { id: string } }> {
  const sdId = await getFirstSdId(page);
  return page.evaluate(
    async ({ sdId, projectName, slugPrefix, taskTitle }) => {
      const project = await window.electronAPI.project.create({
        name: projectName,
        slugPrefix,
        sdId,
      });
      const task = await window.electronAPI.task.create({
        projectId: project.id,
        title: taskTitle,
      });
      return { project, task };
    },
    { sdId, ...options }
  );
}

/**
 * Get the data-testid for an "All Notes" folder tree node.
 *
 * @param sdId - The SD ID
 * @returns The data-testid string (e.g., "folder-tree-node-all-notes:abc123")
 */
export function getAllNotesTestId(sdId: string): string {
  return `folder-tree-node-all-notes:${sdId}`;
}

/**
 * Get the data-testid for a "Recently Deleted" folder tree node.
 *
 * @param sdId - The SD ID
 * @returns The data-testid string (e.g., "folder-tree-node-recently-deleted:abc123")
 */
export function getRecentlyDeletedTestId(sdId: string): string {
  return `folder-tree-node-recently-deleted:${sdId}`;
}

/**
 * Get the data-testid for a user folder tree node.
 *
 * @param folderId - The folder ID (EntityId)
 * @returns The data-testid string (e.g., "folder-tree-node-abc123-def456")
 */
export function getFolderTestId(folderId: string): string {
  return `folder-tree-node-${folderId}`;
}
