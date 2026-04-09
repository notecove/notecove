/**
 * Folder Helper Functions for E2E Tests
 *
 * Provides utilities for creating demo folders in tests.
 * These folders were previously auto-created but are now created manually by tests that need them.
 */

import type { Page } from '../fixtures';
import { waitForFolderTreeUpdate } from './e2e-wait-helpers';

/**
 * Demo folder IDs returned by createDemoFolders
 */
export interface DemoFolderIds {
  work: string;
  projects: string;
  personal: string;
  ideas: string;
  recipes: string;
}

/**
 * Create the demo folder structure that used to be auto-created.
 * If folders already exist (e.g., from a previous test), returns their IDs.
 *
 * Structure:
 * - Work (root)
 *   - Projects (child of Work)
 * - Personal (root)
 *   - Ideas (child of Personal)
 *   - Recipes (child of Personal)
 *
 * @param page - Playwright Page object
 * @param sdId - The Storage Directory ID
 * @returns Object containing all folder IDs
 */
export async function createDemoFolders(page: Page, sdId: string): Promise<DemoFolderIds> {
  const folders = await page.evaluate(async (sdId: string) => {
    const api = window.electronAPI;

    // Helper to find existing folder or create new one
    async function getOrCreateFolder(parentId: string | null, name: string): Promise<string> {
      const existingFolders = await api.folder.list(sdId);
      const existing = existingFolders.find(
        (f: { name: string; parentId: string | null }) => f.name === name && f.parentId === parentId
      );
      if (existing) {
        return existing.id;
      }
      return api.folder.create(sdId, parentId, name);
    }

    // Create/get root folders
    const workId = await getOrCreateFolder(null, 'Work');
    const personalId = await getOrCreateFolder(null, 'Personal');

    // Create/get child folders
    const projectsId = await getOrCreateFolder(workId, 'Projects');
    const ideasId = await getOrCreateFolder(personalId, 'Ideas');
    const recipesId = await getOrCreateFolder(personalId, 'Recipes');

    return {
      work: workId,
      projects: projectsId,
      personal: personalId,
      ideas: ideasId,
      recipes: recipesId,
    };
  }, sdId);

  console.log('[folder-helpers] Created/found demo folders:', JSON.stringify(folders));

  // Wait for Work folder to appear in the tree (check by text, not testId)
  const workButton = page.getByRole('button', { name: /^Work/ }).first();
  try {
    await workButton.waitFor({ state: 'visible', timeout: 10000 });
    console.log('[folder-helpers] Work folder visible');

    // Find and click the chevron to expand Work folder
    // The chevron is inside the button, look for ChevronRightIcon
    const workChevron = workButton.locator('[data-testid="ChevronRightIcon"]').first();
    if (await workChevron.isVisible().catch(() => false)) {
      console.log('[folder-helpers] Clicking Work chevron to expand...');
      await workChevron.click();
      await waitForFolderTreeUpdate(page, folders.projects);
    } else {
      console.log('[folder-helpers] Work folder already expanded or no chevron');
    }
  } catch (e) {
    console.log('[folder-helpers] Work folder not found:', e);
  }

  // Wait for Personal folder and expand it
  const personalButton = page.getByRole('button', { name: /^Personal/ }).first();
  try {
    await personalButton.waitFor({ state: 'visible', timeout: 5000 });
    console.log('[folder-helpers] Personal folder visible');

    // Find and click the chevron to expand Personal folder
    const personalChevron = personalButton.locator('[data-testid="ChevronRightIcon"]').first();
    if (await personalChevron.isVisible().catch(() => false)) {
      console.log('[folder-helpers] Clicking Personal chevron to expand...');
      await personalChevron.click();
      await waitForFolderTreeUpdate(page, folders.ideas);
    } else {
      console.log('[folder-helpers] Personal folder already expanded or no chevron');
    }
  } catch (e) {
    console.log('[folder-helpers] Personal folder not found:', e);
  }

  // Verify child folders are now visible
  const projectsTestId = `folder-tree-node-${folders.projects}`;
  const ideasTestId = `folder-tree-node-${folders.ideas}`;

  try {
    await page.getByTestId(projectsTestId).waitFor({ state: 'visible', timeout: 5000 });
    console.log('[folder-helpers] Projects folder now visible');
  } catch (e) {
    console.log('[folder-helpers] WARNING: Projects folder still not visible');
  }

  try {
    await page.getByTestId(ideasTestId).waitFor({ state: 'visible', timeout: 5000 });
    console.log('[folder-helpers] Ideas folder now visible');
  } catch (e) {
    console.log('[folder-helpers] WARNING: Ideas folder still not visible');
  }

  return folders;
}

/**
 * Create a single folder with the given name.
 *
 * @param page - Playwright Page object
 * @param sdId - The Storage Directory ID
 * @param name - Folder name
 * @param parentId - Parent folder ID (null for root)
 * @returns The created folder ID
 */
export async function createFolder(
  page: Page,
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<string> {
  const folderId = await page.evaluate(
    async ({ sdId, name, parentId }) => {
      return window.electronAPI.folder.create(sdId, parentId, name);
    },
    { sdId, name, parentId }
  );

  console.log(`[folder-helpers] Created folder "${name}": ${folderId}`);

  // Wait for folder tree to update
  await waitForFolderTreeUpdate(page, folderId);

  return folderId;
}
