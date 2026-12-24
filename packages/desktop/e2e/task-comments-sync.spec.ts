/**
 * Task Comments Cross-Platform Sync E2E Test
 *
 * Verifies that comments added to tasks via iOS (simulated) sync correctly
 * to the desktop app. This tests the critical fix where task CRDT updates
 * were being written to {SD}/notes/ instead of {SD}/tasks/.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import {
  simulateIOSCreateTaskWithComment,
  addCommentToTaskDoc,
  writeTaskCRDTLog,
  writeActivityLogEntry,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createProject,
  listTasks,
  getFirstWindow,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.setTimeout(120000);

test.describe('iOS -> Desktop Task Comment Sync', () => {
  test('task with comment created on iOS syncs comment to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      name: 'desktop-comment-test',
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Comment Sync Project', 'CSP');

    const taskId = 'ios-comment-task-' + Date.now().toString(36);

    // Create task with a comment via iOS simulator
    const { threadId } = await simulateIOSCreateTaskWithComment(storageDir, taskId, {
      title: 'Task With Comment',
      sdId,
      projectId: project.id,
      stateId: 'todo',
      commentContent: 'This is a comment from iOS',
    });

    // Wait for task to sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Verify comment synced to desktop via IPC
    await expect(async () => {
      const threads: { id: string; content: string; authorName: string }[] = await window.evaluate(
        async (tId) => {
          const api = window as unknown as {
            electronAPI: {
              comment: {
                getThreads: (
                  noteId: string
                ) => Promise<{ id: string; content: string; authorName: string }[]>;
              };
            };
          };
          return api.electronAPI.comment.getThreads(tId);
        },
        taskId
      );

      expect(threads.length).toBeGreaterThanOrEqual(1);
      const found = threads.find((t) => t.id === threadId);
      expect(found).toBeTruthy();
      expect(found!.content).toBe('This is a comment from iOS');
      expect(found!.authorName).toBe('iOS User');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Task comment from iOS synced to desktop');
  });

  test('comment added to existing task on iOS syncs to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      name: 'desktop-comment-test',
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Add Comment Project', 'ACP');

    const taskId = 'ios-addcomment-task-' + Date.now().toString(36);

    // Create task with an initial comment
    const { doc } = await simulateIOSCreateTaskWithComment(storageDir, taskId, {
      title: 'Task Without Comment Initially',
      sdId,
      projectId: project.id,
      stateId: 'todo',
      commentContent: 'Initial comment',
    });

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Now add a second comment to the task
    const secondThreadId = addCommentToTaskDoc(doc, {
      content: 'Second comment added later',
      authorName: 'Another iOS User',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 2);
    await writeActivityLogEntry(storageDir, 'task', taskId, 2);

    // Verify both comments synced
    await expect(async () => {
      const threads: { id: string; content: string }[] = await window.evaluate(async (tId) => {
        const api = window as unknown as {
          electronAPI: {
            comment: {
              getThreads: (noteId: string) => Promise<{ id: string; content: string }[]>;
            };
          };
        };
        return api.electronAPI.comment.getThreads(tId);
      }, taskId);

      expect(threads.length).toBe(2);
      expect(threads.find((t) => t.id === secondThreadId)).toBeTruthy();
      expect(threads.find((t) => t.content === 'Second comment added later')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Test] Second comment added on iOS synced to desktop');
  });
});
