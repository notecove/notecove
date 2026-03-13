/**
 * Website Screenshot Capture
 *
 * Launches NoteCove with the Personal 0.3.1 profile and captures diverse
 * screenshots for the marketing website.
 *
 * Run with:
 *   cd packages/desktop && npx playwright test --config screenshot.config.ts
 */

import { test, _electron as electron, type Page, type ElectronApplication } from '@playwright/test';
import { resolve, join } from 'path';
import { mkdirSync, readdirSync } from 'fs';
import { clearMacOSSavedState } from './fixtures';

const OUTPUT_DIR = resolve(
  __dirname,
  '..',
  '..',
  '..',
  'website',
  'public',
  'images',
  'screenshots'
);
const MAIN_PATH = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
const PROFILE_NAME = 'Personal 0.3.1';
const VIEWPORT = { width: 1440, height: 900 };

async function capture(page: Page, name: string) {
  await page.screenshot({ path: join(OUTPUT_DIR, `${name}.png`), type: 'png' });
  console.log(`Captured: ${name}.png`);
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((t) => (window as any).electronAPI.theme.set(t), theme);
  await page.waitForTimeout(1500); // Visual stabilization for screenshot capture
}

test.describe.serial('Website Screenshots', () => {
  test.setTimeout(120000);

  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async () => {
    mkdirSync(OUTPUT_DIR, { recursive: true });
    clearMacOSSavedState();

    console.log('Launching NoteCove...');
    app = await electron.launch({
      args: [MAIN_PATH, `--profile=${PROFILE_NAME}`],
      env: {
        ...process.env,
        NODE_ENV: 'production',
      },
      timeout: 60000,
    });

    page = await app.firstWindow();
    await page.setViewportSize(VIEWPORT);
    await page.waitForTimeout(3000); // Visual stabilization for screenshot capture

    // Handle legal dialog if it appears
    const title = await page.title();
    console.log('First window title:', title);

    if (title.includes('Terms') || title.includes('Legal') || title.includes('Privacy')) {
      console.log('Legal dialog detected — accepting...');
      try {
        const acceptBtn = page.locator('button:has-text("Accept")');
        await acceptBtn.click({ timeout: 5000 });
      } catch {
        console.log('Could not click Accept button');
      }
      console.log('Waiting for main app window...');
      page = await app.waitForEvent('window', { timeout: 30000 });
      await page.setViewportSize(VIEWPORT);
    }

    // Wait for content to load
    console.log('Waiting for app content to load...');
    await page.waitForTimeout(5000); // Visual stabilization for screenshot capture
    try {
      await page.waitForSelector(
        '.ProseMirror, [data-testid="note-list-item"], [data-testid="left-sidebar-panel-group"]',
        {
          timeout: 15000,
        }
      );
      await page.waitForTimeout(2000); // Visual stabilization for screenshot capture
    } catch {
      console.log('Content selectors not found, continuing...');
      await page.waitForTimeout(3000); // Visual stabilization for screenshot capture
    }

    console.log('Main window title:', await page.title());
  });

  test.afterAll(async () => {
    if (app) {
      try {
        await app.close();
      } catch {
        /* ignore */
      }
    }
    console.log(`\nScreenshots saved to: ${OUTPUT_DIR}`);
    for (const file of readdirSync(OUTPUT_DIR)
      .filter((f) => f.startsWith('desktop-'))
      .sort()) {
      console.log(`  ${file}`);
    }
  });

  // --- 01: Main workspace (dark mode, default state) ---
  test('01 - main workspace dark', async () => {
    await setTheme(page, 'dark');
    await capture(page, 'desktop-main-dark');
  });

  // --- 02: Switch to light mode via electronAPI ---
  test('02 - main workspace light', async () => {
    await setTheme(page, 'light');
    await capture(page, 'desktop-main-light');
  });

  // --- 03: Select a note and show editor (light mode) ---
  test('03 - editor with note (light)', async () => {
    try {
      const noteItem = page.locator('[data-testid="note-list-item"]').first();
      if (await noteItem.isVisible({ timeout: 3000 })) {
        await noteItem.click();
        await page.waitForTimeout(2000); // Visual stabilization for screenshot capture
      }
    } catch {
      /* continue */
    }
    await capture(page, 'desktop-editor-light');
  });

  // --- 04: Switch back to dark mode with note selected ---
  test('04 - editor with note (dark)', async () => {
    await setTheme(page, 'dark');
    await capture(page, 'desktop-editor-dark');
  });

  // --- 05: Open settings dialog ---
  test('05 - settings dialog', async () => {
    // Open settings via IPC
    await page.evaluate(() => {
      (window as any).electronAPI.sd.openSettings?.() ??
        (window as any).electronAPI.window?.openSettings?.();
    });
    await page.waitForTimeout(1500); // Visual stabilization for screenshot capture

    // If that didn't work, try Cmd+, via the menu
    try {
      const settingsDialog = page.locator('text=Settings').first();
      if (!(await settingsDialog.isVisible({ timeout: 1000 }))) {
        // Try triggering via keyboard — this goes through the renderer's own handler
        await page.keyboard.press('Meta+Comma');
        await page.waitForTimeout(1500); // Visual stabilization for screenshot capture
      }
    } catch {
      /* continue */
    }

    await capture(page, 'desktop-settings');

    // Close settings
    try {
      const closeBtn = page.locator('[aria-label="close"]');
      if (await closeBtn.isVisible({ timeout: 2000 })) {
        await closeBtn.click();
        await page.waitForTimeout(500); // Visual stabilization for screenshot capture
      }
    } catch {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500); // Visual stabilization for screenshot capture
    }
  });

  // --- 06: Smart folder creation dialog ---
  test('06 - smart folder dialog', async () => {
    try {
      // Look for the + button near Smart Folders in the sidebar
      // The SmartFolderPanel has a create button with a + icon
      const smartFolderSection = page.locator('text=Smart Folders');
      if (await smartFolderSection.isVisible({ timeout: 3000 })) {
        // Find the + button near it
        const addBtn = page.locator('button').filter({
          has: page.locator('svg'),
        });
        // The + button should be near Smart Folders text
        const allBtns = await addBtn.all();
        for (const btn of allBtns) {
          const title = await btn.getAttribute('title');
          const ariaLabel = await btn.getAttribute('aria-label');
          if (
            title?.toLowerCase().includes('smart') ||
            title?.toLowerCase().includes('create') ||
            ariaLabel?.toLowerCase().includes('smart') ||
            ariaLabel?.toLowerCase().includes('create')
          ) {
            await btn.click();
            await page.waitForTimeout(1500); // Visual stabilization for screenshot capture
            break;
          }
        }
      }

      // Check if dialog appeared
      const dialog = page.locator('text=Create Smart Folder');
      if (await dialog.isVisible({ timeout: 2000 })) {
        await capture(page, 'desktop-smart-folder');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500); // Visual stabilization for screenshot capture
      } else {
        console.log('Smart folder dialog not found, skipping...');
      }
    } catch (e) {
      console.log('Smart folder dialog capture failed:', e);
    }
  });

  // --- 07: Open a project window (kanban view) ---
  test('07 - project window', async () => {
    try {
      // Get list of projects via electronAPI
      const projects = (await page.evaluate(() =>
        (window as any).electronAPI.project.list(false)
      )) as Array<{ id: string; name: string; slug: string }>;

      console.log('Projects:', projects.map((p) => `${p.slug}: ${p.name}`).join(', '));

      if (projects.length > 0) {
        const projectId = projects[0].id;
        console.log(`Opening project window for: ${projects[0].name} (${projectId})`);

        // Open the project window
        await page.evaluate(
          (pid) => (window as any).electronAPI.project.openWindow(pid),
          projectId
        );
        await page.waitForTimeout(4000); // Visual stabilization for screenshot capture

        // Find the project window
        const windows = app.windows();
        console.log(`Windows open: ${windows.length}`);

        if (windows.length > 1) {
          // The newest window should be the project window
          const projectPage = windows[windows.length - 1];
          await projectPage.setViewportSize(VIEWPORT);
          await projectPage.waitForTimeout(2000); // Visual stabilization for screenshot capture

          // Capture dark mode kanban
          await capture(projectPage, 'desktop-project-dark');

          // Switch to light mode
          await setTheme(projectPage, 'light');
          await capture(projectPage, 'desktop-project-light');

          // Switch back to dark
          await setTheme(projectPage, 'dark');
        } else {
          console.log('Project window did not open as separate window');
        }
      }
    } catch (e) {
      console.log('Project window capture failed:', e);
    }
  });

  // --- 08: Light mode hero shot with different note ---
  test('08 - hero shot (light)', async () => {
    await setTheme(page, 'light');

    try {
      const noteItems = page.locator('[data-testid="note-list-item"]');
      const count = await noteItems.count();
      if (count > 1) {
        await noteItems.nth(1).click();
        await page.waitForTimeout(2000); // Visual stabilization for screenshot capture
      }
    } catch {
      /* continue */
    }
    await capture(page, 'desktop-hero-light');

    // Reset to dark
    await setTheme(page, 'dark');
  });
});
