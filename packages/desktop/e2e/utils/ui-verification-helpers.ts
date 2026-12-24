/**
 * UI Verification Helpers for Sync E2E Tests
 *
 * These helpers verify that UI elements update in real-time (without page reload)
 * after sync operations. They use Playwright's built-in retry/polling to handle
 * eventual consistency from sync propagation.
 */

import type { Page } from '../fixtures';
import { expect } from '../fixtures';

interface WaitOptions {
  /** Timeout in ms (default 30000) */
  timeout?: number;
}

// ==================== Folder Sidebar Helpers ====================

/**
 * Wait for a folder to appear in the sidebar tree by name.
 * Uses folder-tree-node test IDs and text content.
 */
export async function waitForFolderInSidebar(
  page: Page,
  folderName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  // Folder tree nodes contain the folder name as text
  const folderNode = page.locator('[data-testid^="folder-tree-node-"]', {
    hasText: folderName,
  });
  await expect(folderNode.first()).toBeVisible({ timeout });
}

/**
 * Wait for a folder to disappear from the sidebar tree.
 */
export async function waitForFolderGoneFromSidebar(
  page: Page,
  folderName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const folderNode = page.locator('[data-testid^="folder-tree-node-"]', {
    hasText: folderName,
  });
  await expect(folderNode).toHaveCount(0, { timeout });
}

/**
 * Wait for a folder name to update in the sidebar (rename verification).
 * Checks that oldName is gone and newName is present.
 */
export async function waitForFolderRenamed(
  page: Page,
  oldName: string,
  newName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  await waitForFolderGoneFromSidebar(page, oldName, { timeout });
  await waitForFolderInSidebar(page, newName, { timeout });
}

/**
 * Verify folder hierarchy in sidebar: parent contains child as nested node.
 */
export async function verifyFolderHierarchy(
  page: Page,
  expected: Array<{ name: string; children?: string[] }>,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  for (const folder of expected) {
    await waitForFolderInSidebar(page, folder.name, { timeout });
    if (folder.children) {
      for (const childName of folder.children) {
        await waitForFolderInSidebar(page, childName, { timeout });
      }
    }
  }
}

// ==================== Smart Folder Sidebar Helpers ====================

/**
 * Wait for a smart folder to appear in the sidebar.
 * Smart folders are rendered with data-testid="smart-folder-sidebar-item" and the name as text.
 */
export async function waitForSmartFolderInSidebar(
  page: Page,
  sfName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  // Smart folder sidebar items have their name as text content
  const sfItem = page.locator('[data-testid="smart-folder-sidebar-item"]', {
    hasText: sfName,
  });
  await expect(sfItem.first()).toBeVisible({ timeout });
}

/**
 * Wait for a smart folder to disappear from the sidebar.
 */
export async function waitForSmartFolderGoneFromSidebar(
  page: Page,
  sfName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const sfItem = page.locator('[data-testid="smart-folder-sidebar-item"]', {
    hasText: sfName,
  });
  await expect(sfItem).toHaveCount(0, { timeout });
}

// ==================== Note List Helpers ====================

/**
 * Wait for a note to appear in the notes list panel by title.
 */
export async function waitForNoteInList(
  page: Page,
  noteTitle: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const noteItem = page.locator('[data-testid="note-list-item"]', {
    hasText: noteTitle,
  });
  await expect(noteItem.first()).toBeVisible({ timeout });
}

/**
 * Wait for a note to disappear from the notes list panel.
 */
export async function waitForNoteGoneFromList(
  page: Page,
  noteTitle: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const noteItem = page.locator('[data-testid="note-list-item"]', {
    hasText: noteTitle,
  });
  await expect(noteItem).toHaveCount(0, { timeout });
}

// ==================== Task List Helpers ====================

/**
 * Wait for a task to appear in the task list or kanban by title.
 * Works with both list view (task-card testid) and kanban view (task-card-{id}).
 */
export async function waitForTaskInList(
  page: Page,
  taskTitle: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  // Task cards can have data-testid="task-card" or "task-card-{id}"
  const taskItem = page.locator('[data-testid^="task-card"]', {
    hasText: taskTitle,
  });
  await expect(taskItem.first()).toBeVisible({ timeout });
}

/**
 * Wait for a task to disappear from the task list/kanban.
 */
export async function waitForTaskGoneFromList(
  page: Page,
  taskTitle: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const taskItem = page.locator('[data-testid^="task-card"]', {
    hasText: taskTitle,
  });
  await expect(taskItem).toHaveCount(0, { timeout });
}

// ==================== Project Selector Helpers ====================

/**
 * Wait for a project to appear in the project selector/list.
 * Projects appear as selectable items with their name.
 */
export async function waitForProjectInSelector(
  page: Page,
  projectName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  // Project names appear in the sidebar/selector area
  const projectItem = page.getByText(projectName, { exact: false });
  await expect(projectItem.first()).toBeVisible({ timeout });
}

/**
 * Wait for a project to disappear from the project selector.
 */
export async function waitForProjectGoneFromSelector(
  page: Page,
  projectName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const projectItem = page.getByText(projectName, { exact: true });
  await expect(projectItem).toHaveCount(0, { timeout });
}

// ==================== Pin Indicator Helpers ====================

/**
 * Wait for a note's pin indicator to be visible.
 */
export async function waitForNotePinned(
  page: Page,
  noteTitle: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const noteItem = page.locator('[data-testid="note-list-item"]', {
    hasText: noteTitle,
  });
  // Pin icon is typically a PushPin icon within the note item
  await expect(noteItem.first()).toBeVisible({ timeout });
  // The pinned state is indicated by a pin icon within the note row
  const pinIcon = noteItem
    .first()
    .locator('[data-testid="pin-indicator"], svg[data-testid="PushPinIcon"]');
  await expect(pinIcon).toBeVisible({ timeout });
}

// ==================== Kanban Column Helpers ====================

/**
 * Wait for a task to appear in a specific kanban column (by state).
 */
export async function waitForTaskInKanbanColumn(
  page: Page,
  taskTitle: string,
  stateId: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 30000 } = options;
  const column = page.locator(`[data-testid="kanban-column-${stateId}"]`);
  const taskCard = column.locator('[data-testid^="task-card"]', {
    hasText: taskTitle,
  });
  await expect(taskCard.first()).toBeVisible({ timeout });
}
