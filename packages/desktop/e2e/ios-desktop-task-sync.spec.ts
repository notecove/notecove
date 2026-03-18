/**
 * iOS<->Desktop Task Sync E2E Tests
 *
 * Tests the sync flow between desktop and iOS for task field updates.
 * Complements cross-platform-task-sync.spec.ts with field-level sync tests:
 * title, state, priority, type, and soft-delete.
 *
 * Tasks use a sharded per-item CRDT doc at {SD}/tasks/{first}/{second}/{taskId}/logs/.
 */

import * as Y from 'yjs';
import { test, expect, type Page } from './fixtures';
import { readdir, readFile } from 'fs/promises';
import { join } from 'path';
import { existsSync } from 'fs';
import {
  simulateIOSCreateTask,
  simulateIOSSoftDeleteTask,
  createTaskDoc,
  writeTaskCRDTLog,
  writeActivityLogEntry,
  loadExistingTaskDoc,
  getShardedTaskPath,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  getTask,
  updateTask,
  createSmartFolder,
} from './cross-machine-sync-helpers';
import {
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

test.setTimeout(120000);

/**
 * Generate a valid 26-character Crockford Base32 task ID.
 *
 * Must be a genuine base32 ID (not an arbitrary string) so that
 * normalizeUuid() can encode it for slug computation.
 */
function generateTaskId(): string {
  const ALPHA = '0123456789abcdefghjkmnpqrstvwxyz';
  return Array.from({ length: 26 }, () => ALPHA[Math.floor(Math.random() * 32)]!).join('');
}

test.describe('iOS -> Desktop Task State Change (Kanban DnD)', () => {
  test('task state change on iOS (drag-and-drop) syncs to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Kanban DnD Project', 'KBN');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = 'ios-dnd-task-' + Date.now().toString(36);

    // Create task on iOS with initial state 'todo'
    const doc = createTaskDoc(taskId, {
      title: 'Draggable Task',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for initial sync -- task should appear with stateId 'todo'
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Simulate iOS Kanban drag-and-drop: change stateId from 'todo' to 'doing'
    const metadata = doc.getMap('metadata');
    metadata.set('stateId', 'doing');
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(storageDir, taskId, doc, 2);
    await writeActivityLogEntry(storageDir, 'task', taskId, 2);

    // Wait for state change to sync -- verify desktop sees 'doing'
    await expect(async () => {
      const tasks: { id: string; stateId: string }[] = await window.evaluate(async (projectId) => {
        const api = window as unknown as {
          electronAPI: {
            task: {
              listByProject: (projectId: string) => Promise<{ id: string; stateId: string }[]>;
            };
          };
        };
        return api.electronAPI.task.listByProject(projectId);
      }, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found).toBeTruthy();
      expect(found!.stateId).toBe('doing');
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS Kanban DnD state change synced to desktop');
  });
});

test.describe('iOS -> Desktop Task Field Sync', () => {
  test('task created on iOS with all fields syncs to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Field Test Project', 'FLD');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = 'ios-full-task-' + Date.now().toString(36);

    // Create task with all fields populated
    const doc = createTaskDoc(taskId, {
      title: 'Full Field Task',
      sdId,
      projectId: project.id,
      stateId: 'doing',
      priority: 4,
      typeId: 'feature',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('Full Field Task');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Task with all fields synced to desktop');
  });

  test('task field updates on iOS sync to desktop', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Update Project', 'UPD');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = 'ios-update-task-' + Date.now().toString(36);

    // Create initial task
    const doc = createTaskDoc(taskId, {
      title: 'Initial Title',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Update title
    const metadata = doc.getMap('metadata');
    metadata.set('title', 'Updated Title');
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(storageDir, taskId, doc, 2);
    await writeActivityLogEntry(storageDir, 'task', taskId, 2);

    // Wait for title update to sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('Updated Title');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Task field updates synced to desktop');
  });

  test('task soft-delete on iOS syncs to desktop', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Delete Project', 'DEL');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = 'ios-del-task-' + Date.now().toString(36);

    const doc = await simulateIOSCreateTask(storageDir, taskId, {
      title: 'To Be Deleted',
      sdId,
      projectId: project.id,
    });

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Soft-delete
    await simulateIOSSoftDeleteTask(storageDir, taskId, doc, 2);

    // Wait for deletion to sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      if (found) {
        expect(found.deleted).toBe(true);
      }
    }).toPass({ timeout: 30000 });

    console.log('[Test] Task soft-delete synced to desktop');
  });
});

test.describe('Desktop -> iOS Task Sync', () => {
  test('task created on desktop produces CRDT files for iOS', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Desktop Task Project', 'DTP');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const task = await createTask(window, project.id, 'Desktop Task');
    console.log(`[Test] Created task: ${task.id}`);

    // Verify task CRDT files exist
    const taskPath = getShardedTaskPath(storageDir, task.id);
    const logsDir = join(taskPath, 'logs');

    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
      const files = await readdir(logsDir);
      const crdtFiles = files.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtFiles.length).toBeGreaterThan(0);
    }).toPass({ timeout: 10000 });

    // Verify activity log
    const activityDir = join(storageDir, 'activity');
    await expect(async () => {
      const activityFiles = await readdir(activityDir);
      let found = false;
      for (const file of activityFiles) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(activityDir, file), 'utf-8');
          if (content.includes(`task|${task.id}|`)) {
            found = true;
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    // Verify iOS can read the task
    const doc = await loadExistingTaskDoc(storageDir, task.id);
    const metadata = doc.getMap('metadata');
    expect(metadata.get('title')).toBe('Desktop Task');
    expect(metadata.get('isTask')).toBe(true);

    console.log('[Test] Desktop task CRDT files readable by iOS');
  });

  test('task soft-deleted on desktop updates CRDT files', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Soft Del Project', 'SDP');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const task = await createTask(window, project.id, 'Will Be Deleted');

    // Wait for CRDT files
    const taskPath = getShardedTaskPath(storageDir, task.id);
    await expect(async () => {
      expect(existsSync(join(taskPath, 'logs'))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Soft-delete on desktop
    await window.evaluate(async (taskId) => {
      const api = window as unknown as {
        electronAPI: {
          task: { delete: (taskId: string) => Promise<void> };
        };
      };
      await api.electronAPI.task.delete(taskId);
    }, task.id);

    // No observable signal for CRDT flush to disk; wait for sync barrier
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Verify iOS can read the deleted flag
    const doc = await loadExistingTaskDoc(storageDir, task.id);
    const metadata = doc.getMap('metadata');
    expect(metadata.get('deleted')).toBe(true);

    console.log('[Test] Desktop task soft-delete readable by iOS');
  });
});

test.describe('iOS -> Desktop Task Priority Sync', () => {
  test('task priority changed on iOS syncs to desktop', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Priority iOS Project', 'PIO');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = 'ios-priority-task-' + Date.now().toString(36);

    // Create task with low priority on iOS
    const doc = createTaskDoc(taskId, {
      title: 'Priority Task',
      sdId,
      projectId: project.id,
      priority: 1,
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // iOS changes priority to high (4)
    const metadata = doc.getMap('metadata');
    metadata.set('priority', 4);
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(storageDir, taskId, doc, 2);
    await writeActivityLogEntry(storageDir, 'task', taskId, 2);

    // Verify desktop sees new priority
    await expect(async () => {
      const t = await getTask(window, taskId);
      expect(t).toBeTruthy();
      expect(t!.priority).toBe(4);
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS task priority change synced to desktop');
  });
});

test.describe('Desktop -> iOS Task Field Updates CRDT', () => {
  test('desktop updates task fields -> CRDT metadata updated', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Field CRDT Project', 'FCP');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const task = await createTask(window, project.id, 'CRDT Field Task');

    // Wait for CRDT files
    const taskPath = getShardedTaskPath(storageDir, task.id);
    await expect(async () => {
      expect(existsSync(join(taskPath, 'logs'))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Update multiple fields on desktop (use generic updateTask for CRDT sync;
    // task:updatePriority is a SQLite-only shortcut that doesn't write to CRDT)
    await updateTask(window, task.id, { title: 'Updated CRDT Title', priority: 3 });
    // No observable signal for CRDT flush to disk; wait for sync barrier
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Verify CRDT has updated fields for iOS to read
    const doc = await loadExistingTaskDoc(storageDir, task.id);
    const metadata = doc.getMap('metadata');
    expect(metadata.get('title')).toBe('Updated CRDT Title');
    expect(metadata.get('priority')).toBe(3);

    console.log('[Test] Desktop task field updates readable by iOS via CRDT');
  });
});

test.describe('iOS -> Desktop Task Hashtag Tag Indexing', () => {
  // Regression test: when a task is synced from iOS (via sd-watcher-callbacks.ts),
  // hashtags in the task body content must be indexed in note_tags so that
  // smart folder tag filters can find the task. Previously, upsertTaskFromSync
  // wrote content_text but never called syncNoteIndexes, so note_tags was
  // out of sync with the actual content.
  test('task created on iOS with hashtag in body should appear in smart folder with tag filter', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-task-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Hashtag Tag Test', 'HGT');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = 'ios-hashtag-task-' + Date.now().toString(36);

    // Simulate iOS creating a task with #ios hashtag in body content
    const doc = createTaskDoc(taskId, {
      title: 'Task with iOS hashtag',
      sdId,
      projectId: project.id,
      stateId: 'todo',
      contentText: 'Fix #ios bug in navigation',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for task to sync to desktop
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Verify ios tag was indexed in note_tags (not just content_text)
    const iosTag = await window.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      const tags = await api.electronAPI.tag.getAll();
      return (tags as { id: string; name: string }[]).find((t) => t.name === 'ios') ?? null;
    });
    expect(iosTag).toBeTruthy();

    // Create a smart folder filtering for tasks with the #ios tag
    const sf = await createSmartFolder(
      window,
      sdId,
      'iOS Bugs',
      '🐛',
      {
        version: 1,
        itemTypes: ['task'],
        folderIds: null,
        includeSubfolders: false,
        tagFilter: { includeTagIds: [iosTag!.id], excludeTagIds: null },
        textSearch: null,
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      },
      { field: 'modified', direction: 'desc' }
    );

    // Query the smart folder -- task must appear
    const results = await window.evaluate(async (sfId) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.smartFolder.query(sfId) as Promise<{ id: string }[]>;
    }, sf.id);

    expect(results.find((r) => r.id === taskId)).toBeTruthy();

    console.log('[Test] iOS task hashtag indexed in note_tags and found by smart folder');
  });
});

test.describe('iOS -> Desktop Task Title Creation Sync', () => {
  /**
   * Regression test for the bug where iOS task creation produced an empty title.
   *
   * Real iOS creation uses a two-log pattern:
   *   Log 1 (init): isTask=true, projectId, title=null  (no title yet)
   *   Log 2 (title update): title="My Task"
   *
   * Desktop must see "My Task" — NOT empty string — after both logs sync.
   */
  test('iOS task created with null title in init log shows title from update log on desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-title-create-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Title Create Project', 'TCP');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = generateTaskId();

    // Simulate iOS step 1: write init log with NO title (title=null, not even empty string)
    // This matches initializeTask() which sets title: null
    const doc = new Y.Doc();
    const metadata = doc.getMap('metadata');
    metadata.set('id', taskId);
    metadata.set('sdId', sdId);
    metadata.set('title', null); // iOS initializeTask sets title: null
    metadata.set('isTask', true);
    metadata.set('projectId', project.id);
    metadata.set('stateId', 'todo');
    metadata.set('folderId', null);
    metadata.set('deleted', false);
    metadata.set('pinned', false);
    metadata.set('created', Date.now());
    metadata.set('modified', Date.now());
    const content = doc.getXmlFragment('content');
    content.insert(0, [new Y.XmlElement('paragraph')]);

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Simulate iOS step 2: write title-update log (mirrors updateTaskTitle)
    metadata.set('title', 'iOS Created Task');
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(storageDir, taskId, doc, 2);
    await writeActivityLogEntry(storageDir, 'task', taskId, 2);

    // Desktop must show the title from the second log, not empty string
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found, 'Task should appear on desktop').toBeTruthy();
      expect(found!.title, 'Title must not be empty — desktop must pick up the update log').toBe(
        'iOS Created Task'
      );
    }).toPass({ timeout: 30000 });

    console.log('[Test] ✅ iOS two-log creation: title from update log visible on desktop');
  });

  /**
   * Regression test: when iOS updates a task title AFTER initial creation
   * (separate log file, not the init log), the desktop should pick it up promptly.
   *
   * Bug observed: after editing the title on iOS, it didn't appear on desktop until
   * the user navigated away and back — suggesting a sync delay or missing watcher trigger.
   */
  test('iOS post-creation title update syncs to desktop promptly', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-title-update-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Title Update Project', 'TUP');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const taskId = generateTaskId();

    // Step 1: Create task with a placeholder title (matches "Initial Title" state on iOS)
    const doc = createTaskDoc(taskId, {
      title: 'Original Title',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Step 2: User edits the title on iOS (new CRDT log, separate from creation)
    const metadata = doc.getMap('metadata');
    metadata.set('title', 'Updated By iOS Edit');
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(storageDir, taskId, doc, 2);
    await writeActivityLogEntry(storageDir, 'task', taskId, 2);

    // Desktop must reflect the new title promptly (within 30s, not requiring navigation)
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found, 'Task should still be on desktop').toBeTruthy();
      expect(found!.title, 'Desktop must show updated title without needing navigation').toBe(
        'Updated By iOS Edit'
      );
    }).toPass({ timeout: 30000 });

    console.log('[Test] ✅ iOS post-creation title update synced to desktop promptly');
  });
});

test.describe('iOS -> Desktop Task Slug Sync', () => {
  /**
   * Regression test for the bug where tasks created on iOS had no slug in the
   * kanban board and did not sync to desktop promptly.
   *
   * Root causes fixed:
   *   1. computeTaskSlug was never implemented in the JS bridge (always nil from Swift)
   *   2. CreateTaskView never inserted the task into the DB after creation —
   *      it relied on the slow background fullSync() instead of syncTask()
   *
   * This test verifies:
   *   - A task written by iOS (CRDT + activity log) syncs to the desktop
   *   - The desktop correctly resolves the project's slugPrefix (not "unknown")
   *   - The slug short form is "{prefix}-{first 3 chars of base32 ID}" as required
   *   - Multiple tasks in the same project each get unique slug prefixes
   */
  test('iOS task slug is correctly formed and syncs to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-slug-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    // Use a distinctive slug prefix so we can assert it wasn't mangled to "unknown"
    const project = await createProject(window, sdId, 'Slug Test Project', 'SLG');
    // No observable signal for project CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Use a valid 26-char Crockford base32 task ID — required so normalizeUuid() can
    // encode it for slug computation. Arbitrary strings like 'ios-task-abc' do NOT work.
    const taskId = generateTaskId();
    const expectedSlugPrefix = taskId.substring(0, 3); // first 3 chars of base32 ID
    const expectedShortSlug = `SLG-${expectedSlugPrefix}`;

    const doc = createTaskDoc(taskId, {
      title: 'Slug Verification Task',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    await writeTaskCRDTLog(storageDir, taskId, doc, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId, 1);

    // Wait for the task to appear on desktop with the correct projectSlugPrefix.
    // We use a typed inline evaluate so we get the full TaskCache including
    // projectSlugPrefix, which is the raw material the desktop uses to compute slugs.
    await expect(async () => {
      const tasks = await window.evaluate(async (projectId) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = window as any;
        return api.electronAPI.task.listByProject(projectId) as Promise<
          { id: string; title: string; projectSlugPrefix: string }[]
        >;
      }, project.id);

      const found = tasks.find((t) => t.id === taskId);
      expect(found, 'Task should appear on desktop after iOS sync').toBeTruthy();
      expect(found!.title).toBe('Slug Verification Task');

      // The projectSlugPrefix must NOT be "unknown" — that would mean the desktop
      // couldn't resolve the project and the slug would be broken.
      expect(found!.projectSlugPrefix, 'projectSlugPrefix must not be "unknown"').not.toMatch(
        /^unknown/i
      );
      expect(found!.projectSlugPrefix).toBe('SLG');

      // Compute the expected slug the same way formatTaskSlug() does:
      // normalizeUuid(taskId) on a valid base32 ID returns it unchanged,
      // so the short slug = "{prefix}-{taskId[0..3]}"
      const computedShortSlug = `${found!.projectSlugPrefix}-${found!.id.substring(0, 3)}`;
      expect(computedShortSlug).toBe(expectedShortSlug);
    }).toPass({ timeout: 30000 });

    console.log(
      `[Test] ✅ iOS task slug correctly formed: ${expectedShortSlug} — synced to desktop`
    );
  });

  test('multiple iOS tasks in same project each get unique slug prefixes', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-slug-multi-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Multi Slug Project', 'MSP');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Generate two tasks guaranteed to have different first 3 chars
    // (regenerate if collision — astronomically unlikely with 32^3 = 32768 possibilities)
    let taskId1 = generateTaskId();
    let taskId2 = generateTaskId();
    while (taskId2.substring(0, 3) === taskId1.substring(0, 3)) {
      taskId2 = generateTaskId();
    }

    const doc1 = createTaskDoc(taskId1, {
      title: 'Multi Slug Task A',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });
    const doc2 = createTaskDoc(taskId2, {
      title: 'Multi Slug Task B',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    await writeTaskCRDTLog(storageDir, taskId1, doc1, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId1, 1);
    await writeTaskCRDTLog(storageDir, taskId2, doc2, 1);
    await writeActivityLogEntry(storageDir, 'task', taskId2, 1);

    // Wait for both tasks to appear with correct projectSlugPrefix
    await expect(async () => {
      const tasks = await window.evaluate(async (projectId) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = window as any;
        return api.electronAPI.task.listByProject(projectId) as Promise<
          { id: string; title: string; projectSlugPrefix: string }[]
        >;
      }, project.id);

      const t1 = tasks.find((t) => t.id === taskId1);
      const t2 = tasks.find((t) => t.id === taskId2);
      expect(t1, 'Task A should sync').toBeTruthy();
      expect(t2, 'Task B should sync').toBeTruthy();

      // Both must resolve the correct project slug prefix
      expect(t1!.projectSlugPrefix).toBe('MSP');
      expect(t2!.projectSlugPrefix).toBe('MSP');

      // Slugs must be distinct
      const slug1 = `${t1!.projectSlugPrefix}-${t1!.id.substring(0, 3)}`;
      const slug2 = `${t2!.projectSlugPrefix}-${t2!.id.substring(0, 3)}`;
      expect(slug1).not.toBe(slug2);

      // Both must match the expected pattern: PREFIX-xxx (3 lowercase Crockford base32 chars)
      // Crockford alphabet: 0-9, a-z excluding i, l, o, u
      const base32Char = '[0-9a-hj-km-np-tv-z]';
      expect(slug1).toMatch(new RegExp(`^MSP-${base32Char}{3}$`));
      expect(slug2).toMatch(new RegExp(`^MSP-${base32Char}{3}$`));
    }).toPass({ timeout: 30000 });

    console.log('[Test] ✅ Multiple iOS tasks each got unique slug prefixes');
  });
});
