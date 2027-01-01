/**
 * E2E: screen reader semantics (GitHub issue #29, WCAG 1.3.1, 2.4.1, 2.4.6, 4.1.2, 4.1.3).
 *
 * Screen readers consume the browser accessibility tree, so these tests assert on what
 * Playwright's ariaSnapshot() reports (roles, names, states, heading outline) in the real
 * Electron renderer. Real speech output is covered by the VoiceOver script (pnpm a11y:voiceover)
 * and the manual checklist in ADR/testing/accessibility.md.
 */

import { test, expect, type Page } from './fixtures';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';
import { clickMenu } from './utils/app-menu';
import { createAndOpenChatChannelWithMessage } from './utils/chat-channel-a11y-helpers';

const openMain = async (page: Page): Promise<void> => {
  await waitForAppReady(page);
  await waitForEditorReady(page, { timeout: 15000 });
};

test.describe('Screen reader semantics: main window', () => {
  test('exposes navigation and main landmarks and a working skip link', async ({ page }) => {
    await openMain(page);
    await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
    await expect(page.getByRole('main', { name: 'Main editor' })).toBeVisible();

    const skip = page.getByRole('link', { name: 'Skip to main content' });
    const target = await skip.getAttribute('href');
    expect(target).toBeTruthy();
    await expect(page.locator(target as string)).toHaveCount(1);
  });

  test('app chrome headings form an outline (no h6 panel titles)', async ({ page }) => {
    await openMain(page);
    // Headings authored by the user live inside the note editor; only judge the app chrome
    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]'))
        .filter((h) => !h.closest('[aria-label="Note editor"]'))
        .map((h) => ({
          text: (h.textContent ?? '').trim().slice(0, 30),
          level: h.getAttribute('aria-level') ?? h.tagName.slice(1),
        }))
    );
    expect(levels.length).toBeGreaterThan(0);
    const wrong = levels.filter((h) => h.level !== '2');
    expect(wrong, 'app panel titles should be level 2').toEqual([]);
  });

  test('collapsible sidebar sections expose their expanded state', async ({ page }) => {
    await openMain(page);
    for (const name of ['Projects', 'Smart Folders', 'Tags']) {
      const toggle = page.getByRole('button', { name, exact: true });
      await expect(toggle, `${name} toggle`).toHaveAttribute('aria-expanded', /true|false/);
    }
  });

  test('live regions for status messages are mounted', async ({ page }) => {
    await openMain(page);
    // Sync status and the notes list announcement exist before anything changes
    expect(await page.locator('[role="status"]').count()).toBeGreaterThanOrEqual(2);
  });
});

test.describe('Screen reader semantics: chat channels (gh#131 ADR review)', () => {
  test('chat panel titles are level-2 headings and their live regions are mounted', async ({
    page,
  }) => {
    await openMain(page);
    await createAndOpenChatChannelWithMessage(page);

    // "Channels" (ChatChannelList) and the selected channel's name (ChatChannelHeader) are
    // both visible at once - each is its own panel's title, so both must be h2.
    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]'))
        .filter((h) => !h.closest('[aria-label="Note editor"]'))
        .map((h) => ({
          text: (h.textContent ?? '').trim().slice(0, 30),
          level: h.getAttribute('aria-level') ?? h.tagName.slice(1),
        }))
    );
    const wrong = levels.filter((h) => h.level !== '2');
    expect(wrong, 'chat panel titles should be level 2').toEqual([]);
    expect(levels.map((h) => h.text)).toContain('Channels');

    // The error-announcement and unread-divider-announcement live regions
    // (LiveAnnouncement) are always mounted, even with nothing to announce yet.
    await expect(page.getByTestId('chat-error-announcement')).toBeAttached();
    await expect(page.getByTestId('chat-unread-announcement')).toBeAttached();
  });
});

test.describe('Screen reader semantics: dialogs', () => {
  test('Settings dialog is named "Settings" without the close button text', async ({
    electronApp,
    page,
  }) => {
    await openMain(page);
    await clickMenu(electronApp, ['NoteCove', 'Settings...']);
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await expect(dialog).toHaveAccessibleName('Settings');
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveAccessibleName('Settings');
  });

  test('moves focus into the dialog and restores it on close (WCAG 2.4.3)', async ({
    electronApp,
    page,
  }) => {
    await openMain(page);
    await page.locator('body').focus();
    await clickMenu(electronApp, ['NoteCove', 'Settings...']);
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const inside = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]'))
    );
    expect(inside, 'focus should be inside the dialog after opening').toBe(true);

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const stillInDialog = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]'))
    );
    expect(stillInDialog).toBe(false);
    const focusLost = await page.evaluate(
      () => document.activeElement === null || document.activeElement === document.documentElement
    );
    expect(focusLost, 'focus must not be dropped to nothing').toBe(false);
  });

  test('Settings dialog accessibility tree matches the golden snapshot', async ({
    electronApp,
    page,
  }) => {
    await openMain(page);
    await clickMenu(electronApp, ['NoteCove', 'Settings...']);
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await expect(dialog).toMatchAriaSnapshot(`
      - dialog "Settings":
        - heading "Settings" [level=2]
    `);
  });

  test('welcome note editor semantics: tasks, table, code block, list', async ({ page }) => {
    await openMain(page);
    const editor = page.locator('.ProseMirror').first();
    await expect(editor.getByRole('table')).toMatchAriaSnapshot(`
      - table:
        - rowgroup:
          - row "Feature Status":
            - columnheader "Feature":
              - paragraph: Feature
            - columnheader "Status":
              - paragraph: Status
    `);
    await expect(editor.getByRole('list').filter({ has: page.getByRole('checkbox') }))
      .toMatchAriaSnapshot(`
      - list:
        - listitem:
          - checkbox "Task, done" [checked]
          - paragraph: Download NoteCove
        - listitem:
          - checkbox "Task, done" [checked]
          - paragraph: Create your first note
        - listitem:
          - checkbox "Task, not done"
          - paragraph: Organize with folders
        - listitem:
          - checkbox "Task, not done"
          - paragraph: Try real-time sync
    `);
    await expect(editor.getByRole('combobox', { name: 'Code language' })).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Copy code' })).toBeVisible();
  });
});

test.describe('Screen reader semantics: kanban and comments', () => {
  test('kanban columns are named regions and a card can be moved with Alt+Arrow', async ({
    page,
    electronApp,
  }) => {
    await openMain(page);
    const sdId = await page.evaluate(
      async () => (await window.electronAPI.sd.list())[0]?.id as string
    );
    const projectId = await page.evaluate(async (sd) => {
      const folders = await window.electronAPI.folder.list(sd);
      const project = await window.electronAPI.project.create({
        name: 'A11y Board',
        slugPrefix: 'a11y',
        sdId: sd,
        defaultFolderId: folders.find((f) => f.name === 'Work')?.id,
      });
      await window.electronAPI.task.create({ projectId: project.id, title: 'Keyboard card' });
      return project.id;
    }, sdId);
    expect(projectId).toBeTruthy();

    await page.getByText('A11y Board').first().click();
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const board = windows[windows.length - 1] as Page;
    await board.waitForLoadState('domcontentloaded');

    const todo = board.getByRole('region', { name: 'To Do' });
    await expect(todo.getByRole('heading', { level: 3, name: 'To Do' })).toBeVisible();
    const card = todo.getByRole('list', { name: 'To Do tasks' }).getByRole('button', {
      name: /Keyboard card/,
    });
    await card.focus();
    await board.keyboard.press('Alt+ArrowRight');
    const doing = board.getByRole('region', { name: 'Doing' });
    const moved = doing.getByRole('button', { name: /Keyboard card/ });
    await expect(moved).toBeVisible();
    await expect(moved).toBeFocused();
    await expect(
      board.getByRole('status').filter({ hasText: 'Moved Keyboard card to Doing' })
    ).toBeVisible();
  });

  test('comment box is named and the panel heading is an h2', async ({ page }) => {
    await openMain(page);
    await page.locator('.ProseMirror').first().click();
    await page.keyboard.press('Meta+a');
    await page.keyboard.press('Meta+Alt+m');
    await expect(page.getByRole('heading', { level: 2, name: 'Comments' })).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: /^(Edit comment|Add a comment|Comment)$/ })
    ).toBeVisible();
  });
});
