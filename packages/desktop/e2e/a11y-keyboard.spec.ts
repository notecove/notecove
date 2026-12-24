/**
 * E2E: keyboard operability and focus visibility (GitHub issue #29, WCAG 2.1.1, 2.1.2, 2.4.7, 2.4.3).
 *
 * axe cannot judge these, so we drive the real Electron renderer with the Tab key.
 */

import { test, expect, type Page } from './fixtures';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';
import { clickMenu } from './utils/app-menu';

interface FocusInfo {
  id: string;
  visible: boolean;
}

/** Describes document.activeElement and whether it shows any focus indicator. */
const describeFocus = (page: Page): Promise<FocusInfo> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { id: 'body', visible: true };
    const name =
      el.getAttribute('aria-label') ?? el.getAttribute('data-testid') ?? el.textContent?.trim();
    const id = `${el.tagName.toLowerCase()}[${el.getAttribute('role') ?? ''}] ${(name ?? '').slice(0, 40)}`;

    // Text-entry surfaces show the caret (and MUI draws a field border), so they are exempt
    const isTextEntry =
      el.isContentEditable ||
      el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.getAttribute('role') === 'textbox';
    if (isTextEntry) return { id, visible: true };

    const cs = getComputedStyle(el);
    const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
    const shadow = cs.boxShadow !== 'none';
    // MUI ButtonBase paints its focus ring on a child ripple element
    const ripple = !!el.querySelector('.Mui-focusVisible');
    // MUI outlined fields (Select, TextField) draw focus as a 2px primary border on the field root
    const fieldBorder = !!el.closest('.MuiInputBase-root.Mui-focused');
    return {
      id,
      visible:
        outline || shadow || ripple || fieldBorder || el.classList.contains('Mui-focusVisible'),
    };
  });

test.describe('Keyboard accessibility', () => {
  test('Tab moves through the main window without a trap and every stop shows focus', async ({
    page,
  }) => {
    await waitForAppReady(page);
    await waitForEditorReady(page, { timeout: 15000 });

    const stops: FocusInfo[] = [];
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      stops.push(await describeFocus(page));
    }

    const distinct = new Set(stops.map((s) => s.id));
    // A trap would keep returning to the same few elements
    expect(distinct.size, `stops: ${[...distinct].join(' | ')}`).toBeGreaterThan(10);

    const invisible = stops.filter((s) => !s.visible).map((s) => s.id);
    expect([...new Set(invisible)], 'focused elements with no visible focus indicator').toEqual([]);
  });

  test('Shift+Tab reverses Tab order', async ({ page }) => {
    await waitForAppReady(page);
    await waitForEditorReady(page, { timeout: 15000 });
    await page.locator('body').click({ position: { x: 1, y: 1 } });

    const forward: string[] = [];
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab');
      forward.push((await describeFocus(page)).id);
    }
    const back: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab');
      back.push((await describeFocus(page)).id);
    }
    expect(back).toEqual(forward.slice(0, 4).reverse());
  });

  test('a dialog takes focus, keeps Tab inside, and Escape closes it', async ({
    electronApp,
    page,
  }) => {
    await waitForAppReady(page);
    await waitForEditorReady(page, { timeout: 15000 });

    await clickMenu(electronApp, ['Help', 'Keyboard Shortcuts']);
    const dialog = page.getByRole('dialog').first();
    await dialog.waitFor({ state: 'visible', timeout: 15000 });

    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"]'))
      );
      expect(inside, `Tab ${i + 1} left the dialog`).toBe(true);
    }

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  });
});
