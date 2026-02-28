/**
 * Website Screenshot Capture Script
 *
 * Launches NoteCove with the Production profile and captures screenshots
 * for the marketing website.
 *
 * Usage:
 *   cd packages/desktop && npx playwright test --config ../../tools/screenshot.config.ts
 *
 * Or directly:
 *   npx tsx tools/capture-screenshots.ts
 */

import { _electron as electron } from '@playwright/test';
import { resolve, join } from 'path';
import { mkdirSync, existsSync, readdirSync, rmSync } from 'fs';
import { homedir } from 'os';

const DESKTOP_DIR = resolve(__dirname, '..', 'packages', 'desktop');
const OUTPUT_DIR = resolve(__dirname, '..', 'website', 'public', 'images', 'screenshots');
const MAIN_PATH = resolve(DESKTOP_DIR, 'dist-electron', 'main', 'index.js');

// Production 0.3.1 profile
const PROFILE_NAME = 'Production 0.3.1';

// Screenshot resolution
const VIEWPORT = { width: 1440, height: 900 };

function clearMacOSSavedState(): void {
  if (process.platform !== 'darwin') return;
  const savedStateDir = join(homedir(), 'Library', 'Saved Application State');
  if (!existsSync(savedStateDir)) return;
  try {
    const entries = readdirSync(savedStateDir);
    for (const entry of entries) {
      if (
        (entry.toLowerCase().includes('electron') || entry.toLowerCase().includes('notecove')) &&
        entry.endsWith('.savedState')
      ) {
        try {
          rmSync(join(savedStateDir, entry), { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

async function waitForApp(page: import('playwright').Page, timeout = 30000): Promise<void> {
  // Wait for the app to fully load - look for the main app container or editor
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      // Check if the main note list or editor is visible
      const hasContent = await page.evaluate(() => {
        return (
          document.querySelector('[class*="noteList"]') !== null ||
          document.querySelector('[class*="EditorPanel"]') !== null ||
          document.querySelector('.ProseMirror') !== null ||
          document.querySelector('[data-testid]') !== null
        );
      });
      if (hasContent) {
        // Give it a moment to fully render
        await page.waitForTimeout(2000);
        return;
      }
    } catch {
      /* page might not be ready */
    }
    await page.waitForTimeout(500);
  }
  console.warn('Warning: Timed out waiting for app content, capturing anyway');
}

async function main() {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  clearMacOSSavedState();

  console.log('Launching NoteCove with Production profile...');

  const app = await electron.launch({
    args: [MAIN_PATH, `--profile=${PROFILE_NAME}`],
    env: {
      ...process.env,
      NODE_ENV: 'production',
    },
    timeout: 60000,
  });

  try {
    const page = await app.firstWindow();

    // Set viewport size for consistent screenshots
    await page.setViewportSize(VIEWPORT);

    console.log('Waiting for app to load...');
    await waitForApp(page);

    // === Screenshot 1: Main workspace (3-panel layout) ===
    console.log('Capturing: desktop-main.png');
    await page.screenshot({
      path: join(OUTPUT_DIR, 'desktop-main.png'),
      type: 'png',
    });

    // === Screenshot 2: Try to show the editor with rich content ===
    // Click on a note that has rich content
    console.log('Capturing: desktop-editor.png');
    try {
      // Click the first note in the list to ensure editor is shown
      const noteItem = await page
        .locator('[class*="noteListItem"], [class*="NoteListItem"], [data-testid*="note-item"]')
        .first();
      if (await noteItem.isVisible()) {
        await noteItem.click();
        await page.waitForTimeout(1500);
      }
    } catch {
      /* continue with whatever is shown */
    }
    await page.screenshot({
      path: join(OUTPUT_DIR, 'desktop-editor.png'),
      type: 'png',
    });

    // === Screenshot 3: Dark mode ===
    console.log('Capturing: desktop-dark.png');
    try {
      // Try to toggle dark mode via the app's theme mechanism
      await page.evaluate(() => {
        // Attempt to toggle via MUI theme or app settings
        document.documentElement.classList.add('dark');
        document.body.style.colorScheme = 'dark';
      });
      // Also try emulating dark mode at the OS level
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(1000);
      await page.screenshot({
        path: join(OUTPUT_DIR, 'desktop-dark.png'),
        type: 'png',
      });
      // Reset
      await page.emulateMedia({ colorScheme: 'light' });
      await page.evaluate(() => {
        document.documentElement.classList.remove('dark');
        document.body.style.colorScheme = 'light';
      });
      await page.waitForTimeout(500);
    } catch (e) {
      console.log('  Dark mode capture failed, skipping:', (e as Error).message);
    }

    // === Screenshot 4: Search ===
    console.log('Capturing: desktop-search.png');
    try {
      // Try keyboard shortcut for search
      await page.keyboard.press('Meta+f');
      await page.waitForTimeout(1000);
      await page.screenshot({
        path: join(OUTPUT_DIR, 'desktop-search.png'),
        type: 'png',
      });
      // Close search
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    } catch (e) {
      console.log('  Search capture failed, skipping:', (e as Error).message);
    }

    // === Screenshot 5: Try to navigate to a project/kanban view ===
    console.log('Capturing: desktop-kanban.png');
    try {
      // Look for a project in the sidebar or try keyboard shortcut
      const projectItem = await page.locator('text=Project').first();
      if (await projectItem.isVisible({ timeout: 2000 })) {
        await projectItem.click();
        await page.waitForTimeout(2000);
        await page.screenshot({
          path: join(OUTPUT_DIR, 'desktop-kanban.png'),
          type: 'png',
        });
      } else {
        console.log('  No project visible, capturing current view as kanban placeholder');
        await page.screenshot({
          path: join(OUTPUT_DIR, 'desktop-kanban.png'),
          type: 'png',
        });
      }
    } catch {
      console.log('  Kanban capture failed, using main view');
    }

    console.log(`\nScreenshots saved to: ${OUTPUT_DIR}`);
    console.log('Files:');
    for (const file of readdirSync(OUTPUT_DIR)) {
      console.log(`  ${file}`);
    }
  } finally {
    try {
      await app.close();
    } catch {
      /* ignore */
    }
  }
}

main().catch((err) => {
  console.error('Screenshot capture failed:', err);
  process.exit(1);
});
