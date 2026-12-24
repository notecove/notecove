/**
 * E2E Tests for Ticket Autolink (gh#130)
 *
 * Verifies the live-typing scanner that turns a bare "PROJECT-xyz" slug typed as prose
 * into a real [[T:id|title]] link: auto-conversion on a unique match, a disambiguation
 * picker on an ambiguous one, exclusion from code spans/blocks and existing [[...]]
 * syntax, undo behavior, and persistence across a note reload.
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import { waitForEditorReady, KEYBOARD_SETTLE } from './utils/e2e-wait-helpers';

// Keep serial mode for port/resource safety, matching task-links.spec.ts's convention.
test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

/** Helper to set up a project for ticket-autolink tests. */
async function setupProject(page: import('playwright').Page) {
  const sdId = await getFirstSdId(page);

  const project = await page.evaluate(async (id) => {
    const newProject = await window.electronAPI.project.create({
      sdId: id,
      name: 'Ticket Autolink Test Project',
      slugPrefix: 'TAL',
    });
    return newProject;
  }, sdId);

  return { sdId, projectId: project.id, projectSlugPrefix: project.slugPrefix };
}

/** Helper to clean up notes and tasks for a given sdId and projectId. */
async function cleanupNotesAndTasks(
  page: import('playwright').Page,
  sdId: string,
  projectId: string
) {
  await page.evaluate(
    async ({ sdId: id, projectId: pid }) => {
      const notes = await window.electronAPI.note.list(id);
      for (const note of notes) {
        await window.electronAPI.note.delete(note.id);
      }
      const tasks = await window.electronAPI.task.listByProject(pid);
      for (const task of tasks) {
        await window.electronAPI.task.delete(task.id);
        await window.electronAPI.task.permanentDelete(task.id);
      }
    },
    { sdId, projectId }
  );
  // Brief settle for UI to process cleanup (no observable signal)
  await page.waitForTimeout(300);
}

/**
 * Creates tasks in `projectId` one at a time until two of them share the same
 * (lowercased) 3-character id prefix, so the ambiguous-slug scenario can be exercised
 * against real task ids rather than a hand-picked fixture (task ids are fully random
 * 26-char Crockford Base32 strings with no way to force a specific value via the public
 * create API). With a 32-symbol alphabet there are 32^3 = 32768 three-char prefixes, so
 * by the birthday paradox a collision is expected after roughly sqrt(1.25 * 32768) ≈ 200
 * tasks; MAX_TOTAL gives overwhelming headroom above that expectation.
 */
async function createTaskIdPrefixCollision(
  page: import('playwright').Page,
  projectId: string
): Promise<{
  prefix: string;
  taskA: { id: string; title: string };
  taskB: { id: string; title: string };
}> {
  return page.evaluate(async (pid) => {
    const seen = new Map<string, { id: string; title: string }>();
    const MAX_TOTAL = 800;
    for (let total = 0; total < MAX_TOTAL; total++) {
      const task = await window.electronAPI.task.create({
        projectId: pid,
        title: `Collision Task ${total}`,
      });
      const prefix = task.id.substring(0, 3).toLowerCase();
      const existing = seen.get(prefix);
      if (existing) {
        return { prefix, taskA: existing, taskB: { id: task.id, title: task.title } };
      }
      seen.set(prefix, { id: task.id, title: task.title });
    }
    throw new Error(`No 3-char task-id-prefix collision found after ${MAX_TOTAL} tasks`);
  }, projectId);
}

test.describe('Ticket Autolink - Unique Match', () => {
  test('auto-chips a bare PROJECT-xyz slug typed as prose when it uniquely matches a task', async ({
    page,
  }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(async (pid) => {
      return window.electronAPI.task.create({ projectId: pid, title: 'Autolink Target' });
    }, projectId);

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    const idPrefix = task.id.substring(0, 3);
    await page.keyboard.type(`See ${projectSlugPrefix}-${idPrefix}`);

    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });
    await expect(linkElement).toContainText('Autolink Target');

    // Typing continues normally after the auto-converted chip.
    await page.keyboard.type(' please');
    await expect(editor).toContainText('See');
    await expect(editor).toContainText('please');
  });
});

test.describe('Ticket Autolink - Ambiguous Match', () => {
  test('opens a disambiguation picker for an ambiguous slug and converts the chosen match', async ({
    page,
  }) => {
    test.setTimeout(90000); // the collision search can create several hundred tasks

    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const collision = await createTaskIdPrefixCollision(page, projectId);

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    await page.keyboard.type(`${projectSlugPrefix}-${collision.prefix}`);

    const picker = page.locator('[role="tooltip"], .MuiPaper-root');
    await expect(picker.getByText(collision.taskA.title, { exact: false })).toBeVisible({
      timeout: 5000,
    });
    await expect(picker.getByText(collision.taskB.title, { exact: false })).toBeVisible();

    // The raw text must be left untouched while the picker is open.
    await expect(editor).toContainText(`${projectSlugPrefix}-${collision.prefix}`);
    await expect(page.locator('.ProseMirror .task-link')).toHaveCount(0);

    await picker.getByText(collision.taskB.title, { exact: false }).first().click();

    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });
    await expect(linkElement).toContainText(collision.taskB.title);
    await expect(linkElement).toHaveCount(1);
  });
});

test.describe('Ticket Autolink - Exclusions', () => {
  test('does not convert a slug-looking token inside inline code or a code block', async ({
    page,
  }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(async (pid) => {
      return window.electronAPI.task.create({ projectId: pid, title: 'Code Context Target' });
    }, projectId);
    const idPrefix = task.id.substring(0, 3);

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Inline code span (markdown shortcut: `text`)
    await page.keyboard.type(`Inline \`${projectSlugPrefix}-${idPrefix}\` here`);
    await page.waitForTimeout(KEYBOARD_SETTLE * 3);

    const inlineCode = page.locator('.ProseMirror code');
    await expect(inlineCode).toBeVisible();
    await expect(page.locator('.ProseMirror .task-link')).toHaveCount(0);

    // Code block
    await page.keyboard.press('Enter');
    await page.keyboard.type('```');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`${projectSlugPrefix}-${idPrefix}`);
    await page.waitForTimeout(KEYBOARD_SETTLE * 3);

    const codeBlock = page.locator('.ProseMirror pre code');
    await expect(codeBlock).toBeVisible();
    await expect(page.locator('.ProseMirror .task-link')).toHaveCount(0);
  });

  test('does not hijack a slug-looking title while typing an explicit [[T:...]] link', async ({
    page,
  }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const { outer, inner } = await page.evaluate(async (pid) => {
      const outerTask = await window.electronAPI.task.create({
        projectId: pid,
        title: 'Outer Link Target',
      });
      const innerTask = await window.electronAPI.task.create({
        projectId: pid,
        title: 'Inner Lookalike',
      });
      return { outer: outerTask, inner: innerTask };
    }, projectId);

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // The outer link's title is itself a slug-shaped token referencing a different real
    // task (`inner`), so if the live scanner incorrectly fired while the cursor was
    // still inside the still-open [[...]] span, it would try to auto-convert that
    // embedded title mid-typing and corrupt the outer syntax.
    const innerPrefix = inner.id.substring(0, 3);
    await page.keyboard.type(`See [[T:${outer.id}|${projectSlugPrefix}-${innerPrefix}]] again`);

    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });
    await expect(linkElement).toHaveCount(1);
    await expect(linkElement).toContainText('Outer Link Target');
    await expect(editor).toContainText('again');
  });
});

test.describe('Ticket Autolink - Undo', () => {
  test('a single Undo right after auto-conversion reverts only the conversion', async ({
    page,
  }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(async (pid) => {
      return window.electronAPI.task.create({ projectId: pid, title: 'Undo Target' });
    }, projectId);
    const idPrefix = task.id.substring(0, 3);

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    const typed = `Checking ${projectSlugPrefix}-${idPrefix}`;
    await editor.pressSequentially(typed, { delay: 20 });

    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    await page.keyboard.press('Meta+Z');

    // The conversion is undone, but the keystrokes that led up to it are not.
    await expect(page.locator('.ProseMirror .task-link')).toHaveCount(0);
    await expect(editor).toContainText(typed);
  });
});

test.describe('Ticket Autolink - Multi-Window Race', () => {
  test('a remote edit arriving mid-conversion does not double-convert or corrupt the link', async ({
    page,
    electronApp,
  }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(async (pid) => {
      return window.electronAPI.task.create({ projectId: pid, title: 'Race Target' });
    }, projectId);
    const idPrefix = task.id.substring(0, 3);

    await page.click('button[title="Create note"]');
    const editor1 = page.locator('.ProseMirror');
    await expect(editor1).toBeVisible({ timeout: 5000 });
    await editor1.click();
    await page.keyboard.type('Start');
    await page.keyboard.press('Enter');
    const noteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');

    // Open a second window and point it at the same note - new windows default to
    // whatever note was last globally selected, not window 1's current note, so it
    // must be selected explicitly.
    const windowPromise = electronApp.waitForEvent('window', { timeout: 10000 });
    await page.evaluate(() => window.electronAPI.testing.createWindow());
    await windowPromise;
    const windows = electronApp.windows();
    const window2 = windows[windows.length - 1];
    await window2.waitForLoadState('domcontentloaded');
    // The newly opened window may default to a read-only note (e.g. the trashed
    // welcome note), so don't require an editable editor until our note is selected.
    const noteListItem2 = window2.locator(
      `[data-testid="note-list-item"][data-note-id="${noteId}"]`
    );
    await expect(noteListItem2).toBeVisible({ timeout: 10000 });
    await noteListItem2.click();
    const editor2 = window2.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor2).toContainText('Start', { timeout: 5000 });

    // Window 1's cursor is in the second (empty) paragraph, where the slug will be
    // typed. Point window 2's cursor at the very start of the FIRST paragraph ("Start")
    // - a different node entirely - so its insert can never land character-interleaved
    // inside the slug window 1 is about to type, however the race times out.
    const firstParagraph2 = editor2.locator('p', { hasText: 'Start' }).first();
    await firstParagraph2.click();
    await window2.keyboard.press('Home');

    // Race: window 1 types the slug character-by-character - letting each keystroke
    // trigger its own async resolveSlugPrefix round-trip via checkForCandidate - while
    // window 2 concurrently inserts unrelated text at the start of the first paragraph.
    // That insert shifts every document position after it (including the whole second
    // paragraph where window 1 is typing), arriving in window 1 as a remote (non-local,
    // non-undo/redo) transaction partway through window 1's in-flight conversion. This
    // exercises the "remote transaction retriggering" risk flagged during Phase 1
    // research: applyResolution() must re-locate the candidate from the live
    // cursor/document rather than trust positions captured before the await, or this
    // would corrupt the replacement range or double-convert.
    await Promise.all([
      editor1.pressSequentially(`${projectSlugPrefix}-${idPrefix}`, { delay: 40 }),
      window2.keyboard.type('Remote edit. ', { delay: 15 }),
    ]);

    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });
    await expect(linkElement).toHaveCount(1);
    await expect(linkElement).toContainText('Race Target');

    // Both edits land intact and uncorrupted in both windows once sync settles - no
    // interleaved/garbled characters, no duplicate [[T:...]] syntax.
    await expect(editor1).toContainText('Remote edit.');
    await expect(editor1).toContainText('Start');
    await expect(editor2.locator('.task-link')).toHaveCount(1);
    await expect(editor2).toContainText('Remote edit.');
    await expect(editor2).toContainText('Start');
  });
});

test.describe('Ticket Autolink - Persistence', () => {
  test('an auto-converted link survives closing and reopening the note', async ({ page }) => {
    const { sdId, projectId, projectSlugPrefix } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(async (pid) => {
      return window.electronAPI.task.create({ projectId: pid, title: 'Persistence Target' });
    }, projectId);
    const idPrefix = task.id.substring(0, 3);

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`See ${projectSlugPrefix}-${idPrefix}`);

    const linkElement = page.locator('.ProseMirror .task-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    const noteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(noteId).toBeTruthy();

    // Create and switch to a second note, then switch back - a stand-in for closing and
    // reopening the original note.
    await page.click('button[title="Create note"]');
    await expect(editor).toBeVisible({ timeout: 5000 });

    await page.locator(`[data-testid="note-list-item"][data-note-id="${noteId}"]`).click();
    await expect(editor).toBeVisible({ timeout: 5000 });

    const reopenedLink = page.locator('.ProseMirror .task-link');
    await expect(reopenedLink).toBeVisible({ timeout: 5000 });
    await expect(reopenedLink).toContainText('Persistence Target');
  });
});
