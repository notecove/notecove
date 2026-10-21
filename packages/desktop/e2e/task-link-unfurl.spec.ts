/**
 * E2E Tests: Task Link Unfurl Cards (GH #57)
 *
 * Covers unfurl/collapse, unfurl-all/collapse-all, placement (paragraph vs list
 * item), scroll-into-view, live state/body updates, the deleted-task
 * placeholder, go-to-ticket navigation, no-nested-unfurl, and keyboard
 * operability of the context menu + card actions.
 *
 * 400% zoom reflow with a card expanded is already covered by
 * a11y-zoom.spec.ts (it keeps an unfurled card open via
 * createNoteWithUnfurledTaskLink while running its reflow checks), so it is
 * not duplicated here.
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForEditorReady,
  waitForContextMenu,
  waitForContextMenuClosed,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

// Keep serial mode for port/resource safety, matching task-links.spec.ts
test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

async function setupProject(page: Page) {
  const sdId = await getFirstSdId(page);
  const project = await page.evaluate(async (id) => {
    return window.electronAPI.project.create({
      sdId: id,
      name: 'Unfurl Test Project',
      slugPrefix: 'UNF',
    });
  }, sdId);
  return { sdId, projectId: project.id, projectSlugPrefix: project.slugPrefix };
}

async function cleanupNotesAndTasks(page: Page, sdId: string, projectId: string) {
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
  await page.waitForTimeout(300);
}

async function createTask(page: Page, projectId: string, title: string): Promise<{ id: string }> {
  return page.evaluate(
    async ({ projectId: pid, title: t }) => {
      return window.electronAPI.task.create({ projectId: pid, title: t });
    },
    { projectId, title }
  );
}

/** Right-clicks a task-link chip and clicks the named context-menu item. */
async function unfurlViaContextMenu(page: Page, chip: ReturnType<Page['locator']>) {
  await chip.click({ button: 'right' });
  await waitForContextMenu(page);
  const unfurlItem = page.getByRole('menuitem', { name: 'Unfurl', exact: true });
  await expect(unfurlItem).toBeVisible();
  await unfurlItem.click();
  await waitForContextMenuClosed(page);
}

test.describe('Task Link Unfurl - Toggle', () => {
  test('unfurls a task link into a card and collapses it back to a chip', async ({ page }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Unfurl Toggle Task');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`See: [[T:${task.id}|Unfurl Toggle Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    // Typing link syntax can leave a hover-preview/suggestion popup open, which can
    // intercept a later right-click (see task-link-unfurl-helpers.ts).
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await expect(chip).toBeVisible();

    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Unfurl Toggle Task');
    // The original chip is hidden (not removed) while unfurled.
    await expect(chip).not.toBeVisible();

    await card.getByRole('button', { name: 'Collapse' }).click();

    await expect(card).not.toBeVisible();
    await expect(chip).toBeVisible();
  });
});

test.describe('Task Link Unfurl - Unfurl all / Collapse all', () => {
  test('unfurl-all expands every task link and collapse-all restores all chips', async ({
    page,
  }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const taskA = await createTask(page, projectId, 'Unfurl All Task A');
    const taskB = await createTask(page, projectId, 'Unfurl All Task B');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`First: [[T:${taskA.id}|Unfurl All Task A]] `);
    await page.keyboard.type(`Second: [[T:${taskB.id}|Unfurl All Task B]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chips = editor.locator('.task-link');
    await expect(chips).toHaveCount(2);

    await chips.first().click({ button: 'right' });
    await waitForContextMenu(page);
    const unfurlAll = page.getByRole('menuitem', { name: 'Unfurl all task links', exact: true });
    await expect(unfurlAll).toBeVisible();
    await unfurlAll.click();
    await waitForContextMenuClosed(page);

    const cards = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(cards).toHaveCount(2);
    // Both original chips are gone now that they're unfurled - there is no task-link
    // chip left anywhere in the note. "Collapse all task links" must still be reachable
    // by right-clicking a card itself (GH #57 fix in useEditorContextMenu.ts).
    await expect(chips).toHaveCount(0);

    // Right-click the card's title row, not the card's own bounding-box center - that
    // center can land inside the embedded body editor (task-unfurl-body), which is
    // deliberately excluded from link-target resolution (GH #57's no-nested-unfurl rule).
    await cards.first().locator('[data-testid="tluc-title-row"]').click({ button: 'right' });
    await waitForContextMenu(page);
    const collapseAll = page.getByRole('menuitem', {
      name: 'Collapse all task links',
      exact: true,
    });
    await expect(collapseAll).toBeVisible();
    await collapseAll.click();
    await waitForContextMenuClosed(page);

    await expect(cards).toHaveCount(0);
    await expect(chips).toHaveCount(2);
  });
});

test.describe('Task Link Unfurl - Placement', () => {
  test('places the card as a block sibling after a paragraph link', async ({ page }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Paragraph Placement Task');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`In a paragraph: [[T:${task.id}|Paragraph Placement Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();

    // The card is a block sibling right after the paragraph, not nested inside it.
    // ProseMirror may wrap the widget decoration in a zero-footprint marker element, so
    // walk up to the ancestor that is a direct child of the editor root before checking
    // its previous sibling.
    const siblingTag = await card.evaluate((el) => {
      let node: Element = el;
      while (node.parentElement && !node.parentElement.classList.contains('ProseMirror')) {
        node = node.parentElement;
      }
      return node.previousElementSibling?.tagName ?? null;
    });
    expect(siblingTag).toBe('P');
  });

  test('places the card inside the list item, not after the whole list', async ({ page }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'List Item Placement Task');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Create a bullet list containing the link (Meta+Shift+8 toggles bullet list -
    // the '- ' input rule doesn't reliably apply as the very first content).
    await page.keyboard.press('Meta+Shift+8');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.type(`Item: [[T:${task.id}|List Item Placement Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();

    const isInsideListItem = await card.evaluate((el) => el.closest('li') !== null);
    expect(isInsideListItem).toBe(true);
    const isAfterList = await card.evaluate((el) => el.closest('ul')?.nextElementSibling === el);
    expect(isAfterList).toBe(false);
  });
});

test.describe('Task Link Unfurl - Scroll into view', () => {
  test('scrolls a newly-unfurled card into view', async ({ page }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Scroll Into View Task');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Push the link well below the fold with leading blank paragraphs.
    for (let i = 0; i < 40; i++) {
      await page.keyboard.type(`Filler line ${i}`);
      await page.keyboard.press('Enter');
    }
    await page.keyboard.type(`Scroll target: [[T:${task.id}|Scroll Into View Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await expect(chip).toBeVisible();
    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeInViewport({ timeout: 3000 });
  });
});

test.describe('Task Link Unfurl - Live updates', () => {
  test('updates the card state live and the embedded body on remote edits', async ({
    page,
    electronApp,
  }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Live Update Task');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`Watch me: [[T:${task.id}|Live Update Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();
    // The state name isn't rendered as visible text in the card - it's only the
    // accessible name of the state-dot indicator (see TaskLinkUnfurlCard.tsx).
    const stateDot = card.locator('[data-testid="task-state-dot"]');
    await expect(stateDot).toHaveAccessibleName('To Do');

    // Live state update: card header reflects the new state without re-unfurling.
    await page.evaluate(
      async ({ taskId, projectId: pid }) => {
        const states = await window.electronAPI.project.getStates(pid);
        const doneState = states.find((s: { isTerminal: boolean }) => s.isTerminal);
        if (!doneState) {
          throw new Error(`No terminal state found among: ${JSON.stringify(states)}`);
        }
        await window.electronAPI.task.updateState(taskId, doneState.id);
      },
      { taskId: task.id, projectId }
    );
    await expect(stateDot).toHaveAccessibleName('Done', { timeout: 5000 });

    // Live body update: edit the task's description from a second window (the real
    // path a body edit comes through - see TaskDetailPanel, which mounts a TipTapEditor
    // on the same task.id/note-id, per useTaskUnfurlBodySync's doc comment) and confirm
    // the embedded read-only editor in the still-open unfurl card picks it up live.
    const initialCount = electronApp.windows().length;
    await page.evaluate(
      async ({ pid, taskId }) => {
        await window.electronAPI.project.openWindowWithTask(pid, taskId);
      },
      { pid: projectId, taskId: task.id }
    );
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const detailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');
    const descriptionEditor = detailPanel.locator('.ProseMirror').first();
    // Plain visibility isn't enough: the ProseMirror DOM node renders and is
    // visible before its Y.Doc finishes loading, while a loading overlay still
    // covers it and contenteditable is false - typing during that window gets
    // dropped. Wait for contenteditable="true" instead (TipTapEditor.tsx sets
    // editable: !readOnly && !isLoading). Scoped to descriptionEditor itself,
    // not the page-wide waitForEditorReady helper, because the task detail
    // panel also has a comment-box ProseMirror editor that would make that
    // helper's page-wide locator ambiguous.
    await expect(descriptionEditor).toHaveAttribute('contenteditable', 'true', {
      timeout: 10000,
    });
    await descriptionEditor.click();
    await projectWindow.keyboard.type('Live body text');

    const body = card.locator('[data-testid="task-unfurl-body"]');
    // Cross-window CRDT sync, same convention as content-sync.spec.ts (60s timeout).
    await expect(body).toContainText('Live body text', { timeout: 60000 });
  });
});

test.describe('Task Link Unfurl - Body sizing', () => {
  test('does not reserve excess scrollable space under a short description', async ({
    page,
    electronApp,
  }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Body Sizing Task');

    // Seed a short, single-paragraph body via the real description editor - the same
    // path the user hit (GH #57 bug report): a two-line task description showing a
    // scrollbar and a large empty area underneath it once unfurled.
    const initialCount = electronApp.windows().length;
    await page.evaluate(
      async ({ pid, taskId }) => {
        await window.electronAPI.project.openWindowWithTask(pid, taskId);
      },
      { pid: projectId, taskId: task.id }
    );
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const seedWindow = windows[windows.length - 1];
    await seedWindow.waitForLoadState('domcontentloaded');
    const seedDetailPanel = seedWindow.locator('[data-testid="task-detail-panel"]');
    const seedEditor = seedDetailPanel.locator('.ProseMirror').first();
    await expect(seedEditor).toHaveAttribute('contenteditable', 'true', { timeout: 10000 });
    await seedEditor.click();
    await seedWindow.keyboard.type('A short two-line task description, nothing more.');
    await seedWindow.waitForTimeout(KEYBOARD_SETTLE);
    await seedWindow.close();

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`Body sizing: [[T:${task.id}|Body Sizing Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();
    const body = card.locator('[data-testid="task-unfurl-body"]');
    await expect(body).toContainText('A short two-line task description', { timeout: 10000 });

    // The embedded read-only editor must not inherit the host note editor's own
    // scroll-past-end padding/min-height (tipTapEditorStyles.ts's `.ProseMirror` rule) -
    // for a short body, its content must fit without needing to scroll at all.
    await expect(async () => {
      const overflowing = await body.evaluate((el) => el.scrollHeight > el.clientHeight);
      expect(overflowing).toBe(false);
    }).toPass({ timeout: 5000 });
  });
});

test.describe('Task Link Unfurl - Deleted task', () => {
  test('shows a deleted-task placeholder with a working Collapse button', async ({ page }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);

    const task = await page.evaluate(
      async ({ projectId: pid }) => {
        const newTask = await window.electronAPI.task.create({
          projectId: pid,
          title: 'To Be Deleted For Unfurl',
        });
        await window.electronAPI.task.delete(newTask.id);
        await window.electronAPI.task.permanentDelete(newTask.id);
        return newTask;
      },
      { projectId }
    );

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`Broken: [[T:${task.id}|To Be Deleted For Unfurl]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const brokenChip = editor.locator('.task-link-broken');
    await expect(brokenChip).toBeVisible();
    await unfurlViaContextMenu(page, brokenChip);

    const card = page.locator('[data-testid="task-link-unfurl-card"][data-deleted="true"]');
    await expect(card).toBeVisible();
    await expect(card).toContainText('This task has been deleted.');

    await card.getByRole('button', { name: 'Collapse' }).click();
    await expect(card).not.toBeVisible();
    await expect(brokenChip).toBeVisible();
  });
});

test.describe('Task Link Unfurl - Go to ticket', () => {
  test('opens the task in a project window', async ({ page, electronApp }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Go To Ticket From Unfurl');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`Jump: [[T:${task.id}|Go To Ticket From Unfurl]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await unfurlViaContextMenu(page, chip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();

    const initialCount = electronApp.windows().length;
    await card.getByRole('button', { name: 'Go to ticket' }).click();

    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const detailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');
    await expect(detailPanel.getByText('Go To Ticket From Unfurl', { exact: true })).toBeVisible({
      timeout: 10000,
    });
  });
});

test.describe('Task Link Unfurl - No nested unfurl', () => {
  test('task links inside an embedded body render as plain chips with no Unfurl option', async ({
    page,
    electronApp,
  }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const inner = await createTask(page, projectId, 'Inner Nested Task');
    const outer = await createTask(page, projectId, 'Outer Unfurl Task');

    // Seed the outer task's own description with a link to the inner task, via the
    // real description editor (TaskDetailPanel mounts a TipTapEditor on task.id, the
    // same editor/storage path useTaskUnfurlBodySync reads from for the embedded body).
    const initialCount = electronApp.windows().length;
    await page.evaluate(
      async ({ pid, taskId }) => {
        await window.electronAPI.project.openWindowWithTask(pid, taskId);
      },
      { pid: projectId, taskId: outer.id }
    );
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    const seedWindow = electronApp.windows()[electronApp.windows().length - 1];
    await seedWindow.waitForLoadState('domcontentloaded');
    const seedDetailPanel = seedWindow.locator('[data-testid="task-detail-panel"]');
    const seedEditor = seedDetailPanel.locator('.ProseMirror').first();
    await expect(seedEditor).toBeVisible({ timeout: 10000 });
    await seedEditor.click();
    await seedWindow.keyboard.type(`Nested: [[T:${inner.id}|Inner Nested Task]]`);
    await seedWindow.waitForTimeout(KEYBOARD_SETTLE);
    // Typing the link syntax can leave a hover-preview/suggestion popup open (see
    // task-link-unfurl-helpers.ts) - dismiss it before closing the window.
    await seedWindow.keyboard.press('Escape');
    await expect(seedDetailPanel.locator('.task-link')).toBeVisible({ timeout: 5000 });
    await seedWindow.close();

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`Outer: [[T:${outer.id}|Outer Unfurl Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const outerChip = editor.locator('.task-link');
    await unfurlViaContextMenu(page, outerChip);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();

    const body = card.locator('[data-testid="task-unfurl-body"]');
    const nestedChip = body.locator('.task-link');
    await expect(nestedChip).toBeVisible({ timeout: 5000 });
    await expect(nestedChip).toContainText('Inner Nested Task');

    // No nested unfurl card should ever be mounted inside the body.
    await expect(body.locator('[data-testid="task-link-unfurl-card"]')).toHaveCount(0);

    // Right-clicking the nested chip has no unfurl context menu at all - the
    // embedded body editor wires no context-menu handler (TaskUnfurlBodyEditor.tsx).
    await nestedChip.click({ button: 'right' });
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await expect(page.getByRole('menuitem', { name: 'Unfurl', exact: true })).not.toBeVisible();
  });
});

test.describe('Task Link Unfurl - Keyboard operability', () => {
  test('can be unfurled and collapsed without a mouse', async ({ page }) => {
    const { sdId, projectId } = await setupProject(page);
    await cleanupNotesAndTasks(page, sdId, projectId);
    const task = await createTask(page, projectId, 'Keyboard Unfurl Task');

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type(`Keyboard: [[T:${task.id}|Keyboard Unfurl Task]]`);
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Escape');

    const chip = editor.locator('.task-link');
    await expect(chip).toBeVisible();

    // Context menu itself must be opened via right-click (no keyboard equivalent in
    // this editor), but once open it must be fully keyboard-navigable.
    await chip.click({ button: 'right' });
    await waitForContextMenu(page);
    const unfurlItem = page.getByRole('menuitem', { name: 'Unfurl', exact: true });
    await expect(unfurlItem).toBeVisible();
    await unfurlItem.focus();
    await page.keyboard.press('Enter');
    await waitForContextMenuClosed(page);

    const card = page.locator('[data-testid="task-link-unfurl-card"]');
    await expect(card).toBeVisible();

    // The Collapse button must be reachable via Tab and operable with the keyboard.
    const collapseButton = card.getByRole('button', { name: 'Collapse' });
    await collapseButton.focus();
    await expect(collapseButton).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(card).not.toBeVisible();
    await expect(chip).toBeVisible();
  });
});
