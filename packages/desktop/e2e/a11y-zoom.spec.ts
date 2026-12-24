/**
 * E2E: text zoom and reflow (GitHub issue #29, WCAG 1.4.4, 1.4.10, 1.4.12).
 *
 * Electron page zoom shrinks the CSS viewport the same way browser zoom does: a 1280px-wide
 * window at 400% is a 320 CSS px viewport. At that size the page must not scroll horizontally
 * (except inside tables, code blocks and the hex viewer), and the WCAG text-spacing override
 * must not clip content.
 */

import { test, expect, type Page } from './fixtures';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';
import { createNoteWithUnfurledTaskLink } from './utils/task-link-unfurl-helpers';

const openMain = async (page: Page): Promise<void> => {
  await waitForAppReady(page);
  await waitForEditorReady(page, { timeout: 15000 });
  // Keep a note with an unfurled task-link card (GH #57) open so reflow checks cover it.
  await createNoteWithUnfurledTaskLink(page);
};

const setZoom = async (
  electronApp: import('@playwright/test').ElectronApplication,
  factor: number
): Promise<void> => {
  await electronApp.evaluate(({ BrowserWindow }, f) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.setSize(1280, 800);
    win?.webContents.setZoomFactor(f);
  }, factor);
};

/** Elements wider than the viewport that are not allowed to scroll sideways on their own. */
const overflowReport = (page: Page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const allowed = 'table, pre, .hex-viewer, [data-allow-hscroll]';
    const offenders: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 && !el.closest(allowed)) {
        // only report if no ancestor clips it
        let clipped = false;
        for (let p = el.parentElement; p; p = p.parentElement) {
          const ov = getComputedStyle(p).overflowX;
          if (ov !== 'visible') {
            const pr = p.getBoundingClientRect();
            if (pr.right <= vw + 1) {
              clipped = true;
              break;
            }
          }
        }
        if (!clipped) offenders.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80));
      }
    }
    return {
      docScroll: document.documentElement.scrollWidth - vw,
      offenders: offenders.slice(0, 10),
    };
  });

test.describe('Text zoom and reflow: main window', () => {
  for (const factor of [2, 4]) {
    test(`reflows at ${factor * 100}% zoom without page-level horizontal scroll`, async ({
      page,
      electronApp,
    }) => {
      await openMain(page);
      await setZoom(electronApp, factor);
      await page.waitForTimeout(500);
      const viewport = await page.evaluate(() => ({
        w: document.documentElement.clientWidth,
        editor: document.querySelector('.ProseMirror')?.getBoundingClientRect().width ?? 0,
        panes: Array.from(document.querySelectorAll('[data-panel], [role="navigation"], main')).map(
          (e) => Math.round(e.getBoundingClientRect().width)
        ),
      }));
      expect(viewport.w).toBeLessThanOrEqual(1280 / factor + 20);
      expect(viewport.editor, 'editor must stay usable').toBeGreaterThanOrEqual(
        Math.min(280, viewport.w - 60)
      );
      const report = await overflowReport(page);
      expect(report.docScroll, `document scrolls sideways at ${factor * 100}%`).toBeLessThanOrEqual(
        1
      );
      expect(report.offenders, 'elements overflow the viewport').toEqual([]);
    });
  }

  test('Folders and Notes panes reflow at 400% zoom', async ({ page, electronApp }) => {
    await openMain(page);
    await setZoom(electronApp, 4);
    for (const name of ['Folders', 'Notes']) {
      await page.getByRole('tab', { name }).click();
      await page.waitForTimeout(300);
      const report = await overflowReport(page);
      expect(report.docScroll, `${name} pane scrolls sideways`).toBeLessThanOrEqual(1);
      expect(report.offenders, `${name} pane overflows the viewport`).toEqual([]);
    }
  });

  test('text-spacing override (WCAG 1.4.12) does not hide the editor', async ({ page }) => {
    await openMain(page);
    await page.addStyleTag({
      content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
        p { margin-bottom: 2em !important; }`,
    });
    await expect(page.locator('.ProseMirror').first()).toBeVisible();
    const report = await overflowReport(page);
    expect(report.docScroll).toBeLessThanOrEqual(1);
  });
});
