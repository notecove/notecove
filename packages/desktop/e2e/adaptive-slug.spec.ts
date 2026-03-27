/**
 * E2E Tests for Adaptive Slug Prefix (NOTE-013)
 *
 * Verifies that task slugs use per-task adaptive prefix lengths:
 * - Colliding tasks get longer prefixes to distinguish them
 * - Non-colliding tasks stay at minimum 3-char prefix
 * - Slugs update live when new tasks create collisions
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import { waitForEditorReady, KEYBOARD_SETTLE } from './utils/e2e-wait-helpers';

// Task ID sets per test (valid 26-char Base32 IDs)
// Each set has two IDs sharing "abc" prefix and one unique "def" prefix
const TASK_IDS = {
  test1: {
    id1: 'abc123ywq0e9gh5myeag1wzpnv', // shares "abc" with id2
    id2: 'abc456ywq0e9gh5myeag1wzpnv', // shares "abc" with id1
    id3: 'defywq0e9gh5myeag1wzpnv123', // unique prefix "def"
  },
  test2: {
    id1: 'abc123ywq0e9gh5myeag2wzpnv', // shares "abc" with id2
    id2: 'abc456ywq0e9gh5myeag2wzpnv', // shares "abc" with id1
    id3: 'defywq0e9gh5myeag2wzpnv123', // unique prefix "def"
  },
  test3: {
    id1: 'abc123ywq0e9gh5myeag3wzpnv', // shares "abc" with id2
    id2: 'abc456ywq0e9gh5myeag3wzpnv', // shares "abc" with id1
    id3: 'defywq0e9gh5myeag3wzpnv123', // unique prefix "def"
  },
};

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

async function setupDemoProject(page: import('playwright').Page, suffix = '') {
  const sdId = await getFirstSdId(page);
  const name = `Demo Project${suffix}`;

  const project = await page.evaluate(
    async ({ id, projName }) => {
      const newProject = await window.electronAPI.project.create({
        sdId: id,
        name: projName,
        slugPrefix: 'DEMO',
      });
      return newProject;
    },
    { id: sdId, projName: name }
  );

  return { sdId, projectId: project.id, projectSlugPrefix: project.slugPrefix, projectName: name };
}

async function createTaskWithId(
  page: import('playwright').Page,
  projectId: string,
  taskId: string,
  title: string
) {
  return page.evaluate(
    async ({ pid, tid, t }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                id: string;
                title: string;
              }) => Promise<{ id: string; title: string; slug: { short: string; full: string } }>;
            };
          };
        }
      ).electronAPI.task.create({
        projectId: pid,
        id: tid,
        title: t,
      });
    },
    { pid: projectId, tid: taskId, t: title }
  );
}

test.describe('Adaptive Slug Prefix', () => {
  test('tasks with colliding prefixes get longer slugs, unique tasks stay short', async ({
    page,
  }) => {
    const ids = TASK_IDS.test1;
    const { sdId, projectId } = await setupDemoProject(page, ' API');

    // Create three tasks with specific IDs
    await createTaskWithId(page, projectId, ids.id1, 'Task Alpha');
    await createTaskWithId(page, projectId, ids.id2, 'Task Beta');
    await createTaskWithId(page, projectId, ids.id3, 'Task Gamma');

    // Re-fetch tasks to get slugs computed with all siblings present
    const [task1, task2, task3] = await page.evaluate(
      async (taskIds) => {
        const api = (window as any).electronAPI.task;
        return Promise.all(taskIds.map((id: string) => api.get(id)));
      },
      [ids.id1, ids.id2, ids.id3]
    );

    // Verify per-task adaptive slugs
    // abc123 and abc456 share "abc" → need 4 chars: abc1, abc4
    expect(task1.slug.short).toBe('DEMO-abc1');
    expect(task2.slug.short).toBe('DEMO-abc4');
    // defywq has no collision → stays at 3 chars: def
    expect(task3.slug.short).toBe('DEMO-def');
  });

  test('task cards display correct adaptive slugs in kanban view', async ({ page }) => {
    const ids = TASK_IDS.test2;
    const { projectId, projectName } = await setupDemoProject(page, ' Kanban');

    await createTaskWithId(page, projectId, ids.id1, 'Task Alpha');
    await createTaskWithId(page, projectId, ids.id2, 'Task Beta');
    await createTaskWithId(page, projectId, ids.id3, 'Task Gamma');

    // Navigate to kanban view for this project
    // Open project in sidebar
    const projectsSection = page.locator('[data-testid="projects-section"]');
    const projectItem = projectsSection.locator('[role="button"]', {
      hasText: projectName,
    });
    await expect(projectItem).toBeVisible({ timeout: 5000 });
    await projectItem.click();
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Look for task cards with correct slugs
    const taskCard1 = page.locator(`[data-testid="task-card-${ids.id1}"]`);
    const taskCard2 = page.locator(`[data-testid="task-card-${ids.id2}"]`);
    const taskCard3 = page.locator(`[data-testid="task-card-${ids.id3}"]`);

    await expect(taskCard1).toBeVisible({ timeout: 5000 });
    await expect(taskCard2).toBeVisible({ timeout: 5000 });
    await expect(taskCard3).toBeVisible({ timeout: 5000 });

    // Check slug text in cards
    const card1Text = await taskCard1.textContent();
    const card2Text = await taskCard2.textContent();
    const card3Text = await taskCard3.textContent();

    expect(card1Text).toContain('DEMO-abc1');
    expect(card2Text).toContain('DEMO-abc4');
    expect(card3Text).toContain('DEMO-def');
  });

  test('task links in editor display adaptive slugs', async ({ page }) => {
    const ids = TASK_IDS.test3;
    const { projectId } = await setupDemoProject(page, ' Links');

    await createTaskWithId(page, projectId, ids.id1, 'Task Alpha');
    await createTaskWithId(page, projectId, ids.id2, 'Task Beta');
    await createTaskWithId(page, projectId, ids.id3, 'Task Gamma');

    // Create a note with task links
    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type task links for all three tasks
    await page.keyboard.type(
      `[[T:${ids.id1}|Task Alpha]] [[T:${ids.id2}|Task Beta]] [[T:${ids.id3}|Task Gamma]]`
    );

    // Wait for task link decorations to render
    const taskLinks = page.locator('.ProseMirror .task-link');
    await expect(taskLinks.first()).toBeVisible({ timeout: 10000 });

    // Get all task link text contents
    const count = await taskLinks.count();
    expect(count).toBe(3);

    const texts: string[] = [];
    for (let i = 0; i < count; i++) {
      texts.push((await taskLinks.nth(i).textContent()) ?? '');
    }

    // Verify adaptive slugs in task link chips
    expect(texts.some((t) => t.includes('DEMO-abc1'))).toBe(true);
    expect(texts.some((t) => t.includes('DEMO-abc4'))).toBe(true);
    expect(texts.some((t) => t.includes('DEMO-def'))).toBe(true);
  });
});
