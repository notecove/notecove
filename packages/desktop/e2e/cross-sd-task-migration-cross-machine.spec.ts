/**
 * E2E Tests: Cross-SD Task Migration — Cross-Machine Flavor
 *
 * Two instances representing different "machines":
 *   - SDM1: has SD X (its own) AND SD Y (SDM2's SD, shared via filesystem)
 *   - SDM2: has SD Y only
 *
 * Verifies the full cross-SD task move flow including:
 *   - Task A moved SDM1/PRJ1 (sdX) → PRJ2 (sdY): creates A' in sdY, soft-deletes A in sdX
 *   - Link rewriting: [[T:A|...]] in a note and in task B's body → [[T:A'|...]]
 *   - Relationship rewriting: task B's parent, blocked-by, discovered-from → A'
 *   - SDM2 visibility: A' appears in PRJ2 (visible from sdY)
 *   - Round-trip: A' moved back to PRJ1 (sdX) → creates A'', A' soft-deleted in sdY
 *   - All links and relationships follow through to A''
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady, SD_INIT_SETTLE, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Add an SD to a running instance and return the new SD's ID. */
async function addSd(page: Page, name: string, path: string): Promise<string> {
  const sdId = await page.evaluate(
    async ({ name, path }) => window.electronAPI.sd.create(name, path),
    { name, path }
  );
  await page.waitForTimeout(SD_INIT_SETTLE);
  return sdId;
}

/** Get the first SD ID for a running instance. */
async function getFirstSdId(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    const first = sds[0];
    if (!first) throw new Error('No SD found');
    return first.id;
  });
}

/** Create a project in the given SD and return its ID. */
async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const p = await window.electronAPI.project.create({ sdId, name, slugPrefix });
      return p.id;
    },
    { sdId, name, slugPrefix }
  );
}

/** Create a task in the given project and return its ID + title. */
async function createTask(
  page: Page,
  projectId: string,
  title: string,
  opts: { content?: string; parentTaskId?: string } = {}
): Promise<{ id: string; title: string }> {
  return page.evaluate(
    async ({ projectId, title, opts }) => {
      const task = await window.electronAPI.task.create({
        projectId,
        title,
        content: opts.content,
        parentTaskId: opts.parentTaskId,
      });
      return { id: task.id, title: task.title };
    },
    { projectId, title, opts }
  );
}

/** Move a task to a different project (cross-SD returns new ID). */
async function moveTaskToProject(
  page: Page,
  taskId: string,
  targetProjectId: string
): Promise<{ id: string; title: string }> {
  return page.evaluate(
    async ({ taskId, targetProjectId }) => {
      const result = await window.electronAPI.task.moveToProject(taskId, targetProjectId);
      return { id: result.id, title: result.title };
    },
    { taskId, targetProjectId }
  );
}

/** List active (non-deleted) tasks in a project. */
async function listActiveTasks(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; title: string; deleted: boolean }>> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.task.list({ projectId });
  }, projectId);
}

/** List deleted tasks in an SD (the "Recently Deleted" pool). */
async function listDeletedTasks(
  page: Page,
  sdId: string
): Promise<Array<{ id: string; title: string }>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return page.evaluate(
    async (sdId) => (window as any).electronAPI.task.list({ sdId, deleted: true }),
    sdId
  );
}

/** Add a blocker relationship: task taskId is blocked by blockerTaskId. */
async function addBlocker(page: Page, taskId: string, blockerTaskId: string): Promise<void> {
  return page.evaluate(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async ({ taskId, blockerTaskId }) =>
      (window as any).electronAPI.task.addBlocker(taskId, blockerTaskId),
    { taskId, blockerTaskId }
  );
}

/** Add a discovered-from relationship: taskId was discovered from sourceTaskId. */
async function addDiscoveredFrom(page: Page, taskId: string, sourceTaskId: string): Promise<void> {
  return page.evaluate(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async ({ taskId, sourceTaskId }) =>
      (window as any).electronAPI.task.addDiscoveredFrom(taskId, sourceTaskId),
    { taskId, sourceTaskId }
  );
}

/** Get blockers for a task. */
async function getBlockers(
  page: Page,
  taskId: string
): Promise<Array<{ id: string; title: string }>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return page.evaluate(
    async (taskId) => (window as any).electronAPI.task.getBlockers(taskId),
    taskId
  );
}

/** Get discovered-from tasks for a task. */
async function getDiscoveredFrom(
  page: Page,
  taskId: string
): Promise<Array<{ id: string; title: string }>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return page.evaluate(
    async (taskId) => (window as any).electronAPI.task.getDiscoveredFrom(taskId),
    taskId
  );
}

/** Get a task's parentTaskId. */
async function getTaskParentId(page: Page, taskId: string): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const task = await page.evaluate(
    async (taskId) => (window as any).electronAPI.task.get(taskId),
    taskId
  );
  return task?.parentTaskId ?? null;
}

/**
 * Create a note in the given SD with the specified title and content text.
 * Using updateTitle with contentText triggers syncNoteIndexes, populating note_task_links.
 */
async function createNoteWithContent(
  page: Page,
  sdId: string,
  title: string,
  contentText: string
): Promise<string> {
  return page.evaluate(
    async ({ sdId, title, contentText }) => {
      const id = await window.electronAPI.note.create(sdId, null, '');
      // updateTitle with contentText calls syncNoteIndexes, populating note_task_links
      await window.electronAPI.note.updateTitle(id, title, contentText);
      return id;
    },
    { sdId, title, contentText }
  );
}

/** Get contentText for a specific note from an SD's notes list. */
async function getNoteContentText(
  page: Page,
  _sdId: string,
  noteId: string
): Promise<string | null> {
  return page.evaluate(async (id) => {
    // Use findByIdPrefix (SELECT *) since note.list excludes content_text for performance
    const results = await window.electronAPI.note.findByIdPrefix(id);
    return results[0]?.contentText ?? null;
  }, noteId);
}

/**
 * Get backlinks (both notes and tasks) pointing to a given target note/task ID.
 * Returns array of { id, title } for each backlink source.
 */
async function getBacklinks(
  page: Page,
  targetId: string
): Promise<Array<{ id: string; title: string }>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return page.evaluate(
    async (targetId) => (window as any).electronAPI.link.getBacklinksEnriched(targetId),
    targetId
  );
}

// ─── Test Suite ───────────────────────────────────────────────────────────────

test.describe('cross-SD task migration — cross-machine visibility with link/relationship rewriting', () => {
  let sdX: string; // SDM1's private SD
  let sdY: string; // Shared SD (SDM1 + SDM2)

  test.beforeEach(() => {
    const testId = Date.now().toString();
    sdX = mkdtempSync(join(tmpdir(), `notecove-csdcm-sdX-${testId}-`));
    sdY = mkdtempSync(join(tmpdir(), `notecove-csdcm-sdY-${testId}-`));
  });

  test.afterEach(() => {
    try {
      rmSync(sdX, { recursive: true, force: true });
      rmSync(sdY, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('full round-trip: move task across SDs rewrites note links, task body links, and relationships; SDM2 sees visibility changes', async ({
    launchInstance,
  }) => {
    // ─── Setup: Launch SDM1 (owns sdX, adds sdY) ──────────────────────────
    const instSDM1 = await launchInstance({ name: 'csdcm-SDM1', storageDir: sdX });
    const wSDM1 = instSDM1.window;
    await waitForEditorReady(wSDM1, { timeout: 20000 });

    const sdXId = await getFirstSdId(wSDM1);
    const sdYId = await addSd(wSDM1, 'Shared SD (Y)', sdY);

    // Launch SDM2 with sdY as its default (and only) SD
    const instSDM2 = await launchInstance({ name: 'csdcm-SDM2', storageDir: sdY });
    const wSDM2 = instSDM2.window;
    await waitForEditorReady(wSDM2, { timeout: 20000 });

    // ─── Create projects ───────────────────────────────────────────────────
    // PRJ1 lives in sdX (SDM1's private SD)
    const prj1Id = await createProject(wSDM1, sdXId, 'PRJ1', 'P1');
    // PRJ2 lives in sdY (shared SD)
    const prj2Id = await createProject(wSDM1, sdYId, 'PRJ2', 'P2');

    // SDM2 should see PRJ2 (in its sdY)
    await expect(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const projects = await wSDM2.evaluate(async () => (window as any).electronAPI.project.list());
      expect(projects.some((p: { id: string }) => p.id === prj2Id)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 15000 });

    // ─── Create task A in PRJ1 (sdX) ──────────────────────────────────────
    const taskA = await createTask(wSDM1, prj1Id, 'Task A');

    // ─── Create task B in PRJ1 with a body link to A, + parent/blocker/discoveredFrom ─
    const taskB = await createTask(wSDM1, prj1Id, 'Task B', {
      content: `[[T:${taskA.id}|Task A]]`,
      parentTaskId: taskA.id,
    });
    await addBlocker(wSDM1, taskB.id, taskA.id);
    await addDiscoveredFrom(wSDM1, taskB.id, taskA.id);

    // ─── Create a note in sdX with a link to task A ────────────────────────
    const noteId = await createNoteWithContent(
      wSDM1,
      sdXId,
      'Linking Note',
      `See [[T:${taskA.id}|Task A]] for context.`
    );

    // Verify initial state of the note
    const noteContentBefore = await getNoteContentText(wSDM1, sdXId, noteId);
    expect(noteContentBefore).toContain(taskA.id);

    await wSDM1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // ─── MOVE A: PRJ1 (sdX) → PRJ2 (sdY) ─────────────────────────────────
    // Cross-SD move: creates A' with new ID in sdY, soft-deletes A in sdX
    const taskAPrime = await moveTaskToProject(wSDM1, taskA.id, prj2Id);
    expect(taskAPrime.id).not.toBe(taskA.id); // New ID assigned for cross-SD move

    await wSDM1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // ─── Checks after first move ───────────────────────────────────────────

    // [SDM1] Original A is in recently deleted of sdX with "[Moved]" prefix
    await expect(async () => {
      const deletedTasks = await listDeletedTasks(wSDM1, sdXId);
      const deletedA = deletedTasks.find((t) => t.id === taskA.id);
      expect(deletedA).toBeDefined();
      expect(deletedA!.title).toBe('[Moved] Task A');
    }).toPass({ intervals: [500, 1000, 2000], timeout: 15000 });

    // [SDM1] A' appears in PRJ2
    await expect(async () => {
      const tasks = await listActiveTasks(wSDM1, prj2Id);
      expect(tasks.some((t) => t.id === taskAPrime.id)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM2] A' appears in PRJ2 (SDM2 can see sdY)
    await expect(async () => {
      const tasks = await listActiveTasks(wSDM2, prj2Id);
      expect(tasks.some((t) => t.id === taskAPrime.id)).toBe(true);
    }).toPass({ intervals: [1000, 2000, 3000], timeout: 30000 });

    // [SDM1] Note's contentText now references A' (not A)
    await expect(async () => {
      const content = await getNoteContentText(wSDM1, sdXId, noteId);
      expect(content).not.toContain(taskA.id);
      expect(content).toContain(taskAPrime.id);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's body link points to A' (verified via getBacklinksEnriched)
    await expect(async () => {
      const backlinks = await getBacklinks(wSDM1, taskAPrime.id);
      const taskBBacklink = backlinks.find((b) => b.id === taskB.id);
      expect(taskBBacklink).toBeDefined();
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] The note also shows up in backlinks of A'
    await expect(async () => {
      const backlinks = await getBacklinks(wSDM1, taskAPrime.id);
      const noteBacklink = backlinks.find((b) => b.id === noteId);
      expect(noteBacklink).toBeDefined();
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's parentTaskId now points to A'
    await expect(async () => {
      const parentId = await getTaskParentId(wSDM1, taskB.id);
      expect(parentId).toBe(taskAPrime.id);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's blocker now points to A'
    await expect(async () => {
      const blockers = await getBlockers(wSDM1, taskB.id);
      expect(blockers.some((b) => b.id === taskAPrime.id)).toBe(true);
      expect(blockers.some((b) => b.id === taskA.id)).toBe(false);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's discovered-from now points to A'
    await expect(async () => {
      const discoveredFrom = await getDiscoveredFrom(wSDM1, taskB.id);
      expect(discoveredFrom.some((d) => d.id === taskAPrime.id)).toBe(true);
      expect(discoveredFrom.some((d) => d.id === taskA.id)).toBe(false);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // ─── MOVE B: PRJ2 (sdY) → PRJ1 (sdX) ─────────────────────────────────
    // Move A' back to PRJ1: cross-SD again, creates A'' with yet another new ID
    const taskAPrimePrime = await moveTaskToProject(wSDM1, taskAPrime.id, prj1Id);
    expect(taskAPrimePrime.id).not.toBe(taskAPrime.id);
    expect(taskAPrimePrime.id).not.toBe(taskA.id);

    await wSDM1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // ─── Checks after second move ──────────────────────────────────────────

    // [SDM2] A' disappears from PRJ2 (it was soft-deleted in sdY)
    await expect(async () => {
      const tasks = await listActiveTasks(wSDM2, prj2Id);
      const found = tasks.find((t) => t.id === taskAPrime.id);
      expect(found).toBeUndefined();
    }).toPass({ intervals: [1000, 2000, 3000], timeout: 30000 });

    // [SDM1] A'' appears in PRJ1
    await expect(async () => {
      const tasks = await listActiveTasks(wSDM1, prj1Id);
      expect(tasks.some((t) => t.id === taskAPrimePrime.id)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] A' is in recently deleted of sdY with "[Moved]" prefix
    // (SDM1 has sdY added, so it can see sdY's recently deleted)
    await expect(async () => {
      const deletedTasks = await listDeletedTasks(wSDM1, sdYId);
      const deletedAPrime = deletedTasks.find((t) => t.id === taskAPrime.id);
      expect(deletedAPrime).toBeDefined();
      expect(deletedAPrime!.title).toBe('[Moved] Task A');
    }).toPass({ intervals: [500, 1000, 2000], timeout: 15000 });

    // [SDM1] Note's contentText now references A'' (not A')
    await expect(async () => {
      const content = await getNoteContentText(wSDM1, sdXId, noteId);
      expect(content).not.toContain(taskAPrime.id);
      expect(content).toContain(taskAPrimePrime.id);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's body link points to A'' (verified via getBacklinksEnriched)
    await expect(async () => {
      const backlinks = await getBacklinks(wSDM1, taskAPrimePrime.id);
      const taskBBacklink = backlinks.find((b) => b.id === taskB.id);
      expect(taskBBacklink).toBeDefined();
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Note is a backlink of A''
    await expect(async () => {
      const backlinks = await getBacklinks(wSDM1, taskAPrimePrime.id);
      expect(backlinks.some((b) => b.id === noteId)).toBe(true);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's parentTaskId now points to A''
    await expect(async () => {
      const parentId = await getTaskParentId(wSDM1, taskB.id);
      expect(parentId).toBe(taskAPrimePrime.id);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's blocker now points to A''
    await expect(async () => {
      const blockers = await getBlockers(wSDM1, taskB.id);
      expect(blockers.some((b) => b.id === taskAPrimePrime.id)).toBe(true);
      expect(blockers.some((b) => b.id === taskAPrime.id)).toBe(false);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });

    // [SDM1] Task B's discovered-from now points to A''
    await expect(async () => {
      const discoveredFrom = await getDiscoveredFrom(wSDM1, taskB.id);
      expect(discoveredFrom.some((d) => d.id === taskAPrimePrime.id)).toBe(true);
      expect(discoveredFrom.some((d) => d.id === taskAPrime.id)).toBe(false);
    }).toPass({ intervals: [500, 1000, 2000], timeout: 10000 });
  });
});
