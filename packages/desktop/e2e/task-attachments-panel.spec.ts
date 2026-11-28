/**
 * E2E test for gh#106 / Phase 5: the "View all attachments" toolbar button
 * on a task's body editor is currently a no-op (onAttachmentsPanelClick is
 * never wired through TaskDetailPanel.tsx, unlike EditorPanel.tsx for notes).
 * Clicking it must open the AttachmentsPanel and list the task's attachments.
 */

import { test, expect } from './fixtures';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import { selectTaskInMainWindow } from './utils/image-drop-test-helpers';

function createTempFile(filename: string, content: string): string {
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-task-attach-panel-'));
  const filePath = join(tempDir, filename);
  writeFileSync(filePath, content, 'utf-8');
  return filePath;
}

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

test.describe('Task Attachments Panel (gh#106, Phase 5)', () => {
  test('toolbar button opens the attachments panel and lists the task attachment', async ({
    page,
  }) => {
    const sdId = await getFirstSdId(page);
    const project = await createProject(page, sdId, 'Task Attachments Panel Project', 'tap1');
    const task = await createTask(page, project.id, 'Task With An Attachment');

    const filePath = createTempFile('task-report.txt', 'Task attachment content');
    await page.evaluate(
      async ({ taskId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile('task', taskId, sdId, filePath, 'text/plain');
      },
      { taskId: task.id, sdId, filePath }
    );

    await selectTaskInMainWindow(page, 'Task With An Attachment');

    const rightPanel = page.locator('#right-panel');
    const taskEditor = rightPanel.locator('.ProseMirror:not([aria-label="Add a comment"])');
    await expect(taskEditor).toBeVisible({ timeout: 5000 });

    const panel = page.getByTestId('attachments-panel');
    await expect(panel).not.toBeVisible();

    const toolbarButton = rightPanel.getByTestId('toolbar-attachments-panel-button');
    await expect(toolbarButton).toBeVisible({ timeout: 5000 });
    await toolbarButton.click();

    await expect(panel).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('task-report.txt')).toBeVisible({ timeout: 5000 });
  });
});
