/**
 * E2E tests for backlinks panel persistence during navigation.
 *
 * Regression test for the bug where the backlinks panel required two clicks
 * to open on a task after navigating note→task when the panel was already open.
 *
 * Root cause: TaskDetailPanel has a loading state (spinner) that hides the
 * PanelGroup. The expand/collapse useEffect fires during loading when
 * sidePanelRef is null, so expand() is never called. When loading completes
 * the effect didn't re-run, leaving the panel visually collapsed even though
 * showBacklinksPanel=true. First click toggled it to false (no visible change),
 * second click toggled to true and actually expanded it.
 *
 * Fix: `loading` added to the useEffect dependency array in TaskDetailPanel so
 * the effect re-fires when loading completes, calling expand() with a valid ref.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';

/** Send menu:viewBacklinks to the minimal window (identified by URL). */
async function triggerViewBacklinks(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }) => {
    const wins = BrowserWindow.getAllWindows();
    const minWin = wins.find(
      (w) => !w.isDestroyed() && w.webContents.getURL().includes('minimal=true')
    );
    minWin?.webContents.send('menu:viewBacklinks');
  });
}

test.describe('Backlinks panel persistence', () => {
  let instance: ElectronApplication;
  let mainWindow: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'backlinks-persistence-instance',
      timeout: 60000,
    });
    instance = inst.app;
    mainWindow = inst.window;
    await waitForAppReady(mainWindow);
    // Double-click opens a tab by default on macOS (OpenIn='tab'); these tests
    // need the minimal-window path, so force 'window'.
    await mainWindow.evaluate(async () => {
      await window.electronAPI.appState.set('openIn', 'window');
    });
  });

  test('backlinks panel auto-expands after note→task navigation via task chip', async () => {
    // ── Setup ──────────────────────────────────────────────────────────────────

    const sdId = await getFirstSdId(mainWindow);
    const project = await createProject(mainWindow, sdId, 'Backlinks Persist Project', 'BPP');
    const task = await createTask(mainWindow, project.id, 'Backlinks Persist Task');

    // Create a note that links to the task entirely via IPC, bypassing the
    // editor UI.  This avoids the 300ms title-debounce race where the initial
    // load sequence fires handleUpdateTitle("Untitled") concurrently with the
    // user's typed title save.  The test is about backlinks panel behaviour,
    // not note-creation UI, so IPC creation is the right approach here.
    //
    // The [[T:id|title]] pattern in contentText causes syncNoteIndexes() to
    // populate note_task_links, which is what makes this note appear in the
    // task's backlinks panel.
    const noteContentText = `Backlinks Persist Note\nLinks to task: [[T:${task.id}|Backlinks Persist Task]]`;
    await mainWindow.evaluate(
      async ({ sdId, title, contentText }) => {
        const noteId = await window.electronAPI.note.create(sdId, null, title);
        await window.electronAPI.note.updateTitle(noteId, title, contentText);
      },
      { sdId, title: 'Backlinks Persist Note', contentText: noteContentText }
    );

    // Wait for syncNoteIndexes() to index the [[T:id|...]] task link so it
    // appears as a backlink on the task.
    await mainWindow.waitForTimeout(CRDT_SYNC_BARRIER);

    // ── Open task in minimal window ────────────────────────────────────────────

    const tasksButton = mainWindow.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    const taskCard = mainWindow.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 10000 });

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await taskCard.dblclick();
    const minimalPage = await windowPromise;

    // Wait for the task to load in the minimal window
    await expect(minimalPage.getByText('Backlinks Persist Task')).toBeVisible({ timeout: 10000 });

    // ── Step 3: open backlinks in the minimal window ───────────────────────────

    await triggerViewBacklinks(instance);

    // Backlinks panel header must appear
    const backlinksHeader = minimalPage.getByText('Backlinks', { exact: true });
    await expect(backlinksHeader).toBeVisible({ timeout: 5000 });

    // The note we created must appear in the task's backlinks list
    const noteBacklinkItem = minimalPage.getByText('Backlinks Persist Note', { exact: true });
    await expect(noteBacklinkItem).toBeVisible({ timeout: 10000 });

    // ── Step 4: navigate to the note via the backlinks panel ───────────────────

    await noteBacklinkItem.click();

    // Minimal window switches to EditorPanel (note-only view, no task list
    // sidebar).  Wait for the editor to become editable.
    const noteEditor = minimalPage.locator('.ProseMirror');
    await expect(noteEditor).toBeVisible({ timeout: 5000 });

    // Backlinks panel stays open (state persists)
    await expect(backlinksHeader).toBeVisible();

    // ── Step 5: navigate back to the task via a typed task-link chip ──────────
    //
    // The note was created via IPC so its CRDT is blank.  We type the task
    // link directly into the minimal window's editor; TipTap renders it as a
    // clickable chip.  Clicking the chip calls onTaskClick → handleTaskSelect,
    // which switches the minimal window back to TaskDetailPanel.  This is the
    // same note→task transition that exposed the regression.

    await noteEditor.click();
    await minimalPage.keyboard.type(`[[T:${task.id}|Backlinks Persist Task]]`);

    const taskChip = minimalPage.locator('.ProseMirror .task-link');
    await expect(taskChip).toBeVisible({ timeout: 5000 });
    await taskChip.click();

    const openTaskButton = minimalPage.getByRole('button', { name: /open task/i });
    await expect(openTaskButton).toBeVisible({ timeout: 5000 });
    await openTaskButton.click();

    // Task detail panel should load in the minimal window.
    // Use { exact: true } because the note's content preview in the backlinks
    // panel may also contain a substring match from the [[T:...|title]] syntax.
    await expect(minimalPage.getByText('Backlinks Persist Task', { exact: true })).toBeVisible({
      timeout: 10000,
    });

    // ── Step 6 (THE REGRESSION): backlinks panel must auto-expand ─────────────
    //
    // Before the fix: showBacklinksPanel=true but the panel was visually
    // collapsed (expand() skipped during loading). First click would close it
    // (true→false, no visual change), second click would open it (false→true).
    // Now the panel should already be visible without any menu interaction.

    await expect(backlinksHeader).toBeVisible({ timeout: 10000 });
  });

  test('backlinks panel auto-expands after note→task navigation via backlinks panel', async () => {
    // ── Setup ──────────────────────────────────────────────────────────────────
    //
    // This test mirrors the user's exact workflow:
    //   task (backlinks open) → click note in backlinks → note loads →
    //   click task in NOTE's backlinks → task loads → backlinks should stay open
    //
    // The key difference from the chip-based test: navigating back to the task
    // via a task backlink item in the BacklinksPanel, not via a task-link chip
    // in the editor.

    const sdId = await getFirstSdId(mainWindow);
    const project = await createProject(mainWindow, sdId, 'BPP2 Project', 'BP2');
    const task = await createTask(mainWindow, project.id, 'BPP2 Task');

    // Create note that links to the task (note → task link via [[T:...]]).
    const noteId = await mainWindow.evaluate(
      async ({ sdId, title }) => {
        return window.electronAPI.note.create(sdId, null, title);
      },
      { sdId, title: 'BPP2 Note' }
    );
    const noteContentText = `BPP2 Note\nLinks to task: [[T:${task.id}|BPP2 Task]]`;
    await mainWindow.evaluate(
      async ({ noteId, title, contentText }) => {
        await window.electronAPI.note.updateTitle(noteId, title, contentText);
      },
      { noteId, title: 'BPP2 Note', contentText: noteContentText }
    );

    // Also update the task's description to link BACK to the note (task → note
    // link via [[N:...]]).  This makes the task appear in the note's backlinks
    // panel, which is how the user navigates back to the task.
    const taskDescContentText = `BPP2 Task\nLinks to note: [[N:${noteId}|BPP2 Note]]`;
    await mainWindow.evaluate(
      async ({ taskId, contentText }) => {
        await window.electronAPI.note.updateTitle(taskId, 'BPP2 Task', contentText);
      },
      { taskId: task.id, contentText: taskDescContentText }
    );

    // Wait for syncNoteIndexes() to index both directions of links.
    await mainWindow.waitForTimeout(CRDT_SYNC_BARRIER);

    // ── Open task in minimal window ────────────────────────────────────────────

    const tasksButton = mainWindow.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    const taskCard = mainWindow.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 10000 });

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await taskCard.dblclick();
    const minimalPage = await windowPromise;

    // Wait for the task to load in the minimal window
    await expect(minimalPage.getByText('BPP2 Task')).toBeVisible({ timeout: 10000 });

    // ── Open backlinks panel ──────────────────────────────────────────────────

    await triggerViewBacklinks(instance);

    const backlinksHeader = minimalPage.getByText('Backlinks', { exact: true });
    await expect(backlinksHeader).toBeVisible({ timeout: 5000 });

    // The note must appear in the task's backlinks list
    const noteBacklinkItem = minimalPage.getByText('BPP2 Note', { exact: true });
    await expect(noteBacklinkItem).toBeVisible({ timeout: 10000 });

    // ── Navigate to the note via backlinks panel ──────────────────────────────

    await noteBacklinkItem.click();

    // Minimal window switches to EditorPanel.
    const noteEditor = minimalPage.locator('.ProseMirror');
    await expect(noteEditor).toBeVisible({ timeout: 5000 });

    // Backlinks panel stays open on the note
    await expect(backlinksHeader).toBeVisible({ timeout: 5000 });

    // The TASK must appear in the NOTE's backlinks (because task description
    // links to this note via [[N:noteId|...]]).
    const taskBacklinkItem = minimalPage.getByText('BPP2 Task', { exact: true });
    await expect(taskBacklinkItem).toBeVisible({ timeout: 10000 });

    // ── Navigate back to the task via backlinks panel (THE USER'S FLOW) ───────

    await taskBacklinkItem.click();

    // Task detail panel should load in the minimal window.
    // Use { exact: true } because the note's body shows "Links to task: BPP2 Task"
    // which would otherwise match this locator and cause a strict mode violation.
    await expect(minimalPage.getByText('BPP2 Task', { exact: true })).toBeVisible({
      timeout: 10000,
    });

    // ── THE REGRESSION: backlinks panel must auto-expand ──────────────────────
    //
    // The user reported this scenario still fails: backlinksPanelOpen=true but
    // the panel is visually collapsed. First menu toggle goes true→false (no
    // visual change), second goes false→true (panel finally opens).

    await expect(backlinksHeader).toBeVisible({ timeout: 10000 });
  });
});
