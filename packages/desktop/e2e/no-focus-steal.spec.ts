/**
 * E2E Tests: e2e runs must not steal OS focus (GH #56)
 *
 * Spies on every way the main process can show or focus a window (BrowserWindow.show, focus,
 * showInactive, moveTop, and app.focus), drives the paths that used to do that, and asserts none
 * of them fired. Hidden windows are trivially "not focused", so asserting on isFocused() would
 * prove nothing; counting the calls is what catches a regression.
 *
 * The spies swallow the calls, so a regression cannot steal focus while this spec runs.
 */

import { writeFileSync } from 'fs';
import { join } from 'path';
import { test, expect } from './fixtures';
import { cliRequest, getFirstSdId, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import type { ElectronApplication } from 'playwright';

async function installFocusSpies(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const calls: string[] = [];
    (globalThis as { __focusCalls?: string[] }).__focusCalls = calls;
    const proto = BrowserWindow.prototype as unknown as Record<string, unknown>;
    for (const method of ['show', 'focus', 'showInactive', 'moveTop']) {
      proto[method] = () => {
        calls.push(`BrowserWindow.${method}`);
      };
    }
    (electronApp as unknown as { focus: () => void }).focus = () => {
      calls.push('app.focus');
    };
  });
}

async function focusCalls(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => [...((globalThis as { __focusCalls?: string[] }).__focusCalls ?? [])]);
}

async function clearFocusCalls(app: ElectronApplication): Promise<void> {
  await app.evaluate(() => {
    const calls = (globalThis as { __focusCalls?: string[] }).__focusCalls;
    if (calls) calls.length = 0;
  });
}

test.describe('E2E runs do not steal OS focus (GH #56)', () => {
  test.setTimeout(120000);

  test('no window show/focus or app.focus while exercising window-opening paths', async ({
    launchInstance,
    testUserDataDir,
  }) => {
    const name = `no-focus-${Date.now()}`;
    const { window, app } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });
    await installFocusSpies(app);

    // Positive control: the spies do record calls, so an empty result below means something
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.show();
    });
    expect(await focusCalls(app)).toEqual(['BrowserWindow.show']);
    await clearFocusCalls(app);

    const socket = getTestSocketPath(name);
    const sdId = await getFirstSdId(window);
    const created = await cliRequest(socket, 'POST', '/cli/notes', {
      sdId,
      content: '# Focus probe\n\nbody\n',
    });
    expect(created.statusCode).toBe(200);
    const noteId =
      (created.body as { id?: string; noteId?: string }).id ??
      (created.body as { noteId: string }).noteId;

    // New note window
    const noteWindow = app.waitForEvent('window', { timeout: 15000 });
    await window.evaluate((id) => window.electronAPI.window.openNoteInNewWindow(id), noteId);
    await (await noteWindow).waitForLoadState('domcontentloaded');

    // Sync status window, opened twice so the "already open, focus it" path runs
    const syncWindow = app.waitForEvent('window', { timeout: 15000 });
    await window.evaluate(() => window.electronAPI.sync.openWindow());
    await (await syncWindow).waitForLoadState('domcontentloaded');
    await window.evaluate(() => window.electronAPI.sync.openWindow());

    // JSON viewer window
    const jsonWindow = app.waitForEvent('window', { timeout: 15000 });
    await window.evaluate(() => window.electronAPI.window.openJSONViewer({ a: 1 }, 'Probe'));
    await (await jsonWindow).waitForLoadState('domcontentloaded');

    // Project window: open it, then re-open it (plain and with a task) so the "already open,
    // focus it" paths run
    const sdForProject = sdId;
    const project = await window.evaluate(
      (sd) =>
        window.electronAPI.project.create({
          name: 'Focus Probe',
          slugPrefix: 'FPR',
          sdId: sd,
        }),
      sdForProject
    );
    const projectWindow = app.waitForEvent('window', { timeout: 15000 });
    await window.evaluate((id) => window.electronAPI.project.openWindow(id), project.id);
    await (await projectWindow).waitForLoadState('domcontentloaded');
    await window.evaluate((id) => window.electronAPI.project.openWindow(id), project.id);
    await window.evaluate(
      (id) => window.electronAPI.project.openWindowWithTask(id, 'no-such-task'),
      project.id
    );

    // Folder navigation chip
    await window.evaluate(() => window.electronAPI.folder.emitSelected('does-not-exist'));

    // CLI "open" and open-file raise the app
    const opened = await cliRequest(socket, 'POST', '/cli/open', { noteId });
    expect(opened.statusCode).toBe(200);
    const mdPath = join(testUserDataDir, 'probe.md');
    writeFileSync(mdPath, '# probe\n');
    await cliRequest(socket, 'POST', '/instance/open-file', { filePath: mdPath });

    expect(await focusCalls(app)).toEqual([]);
  });
});
