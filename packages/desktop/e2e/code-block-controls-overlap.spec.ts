/**
 * E2E Tests: code block controls never cover the code (GH #62)
 *
 * The line-number toggle, copy button and language select used to be overlaid on the top
 * right of the code area, hiding the end of a long first line. They now sit in their own
 * header strip above the code, so no line of text may intersect any control.
 */

import { test, expect, type Page } from './fixtures';
import { cliRequest, getFirstSdId, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

// One long first line so it fills the block's width (and wraps), reaching under the controls
const LONG_FIRST_LINE = 'const first = "' + 'lorem ipsum dolor sit amet '.repeat(12) + '";';

function codeNoteMarkdown(title: string, language: string): string {
  return [`# ${title}`, '', '```' + language, LONG_FIRST_LINE, 'second line', '```', ''].join('\n');
}

/** Every text line box in the code that intersects a control, as "line rect vs control name" */
async function findOverlaps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const code = document.querySelector<HTMLElement>('.ProseMirror pre code');
    if (!code) return ['code block not rendered'];

    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        '.ProseMirror pre [aria-label="Toggle line numbers"], ' +
          '.ProseMirror pre [aria-label^="Cop"], ' +
          '.ProseMirror pre [aria-label="Code language"]'
      ),
    ];
    if (controls.length !== 3) return [`expected 3 controls, found ${controls.length}`];

    const range = document.createRange();
    range.selectNodeContents(code);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);

    const overlaps: string[] = [];
    for (const control of controls) {
      const c = control.getBoundingClientRect();
      for (const l of lines) {
        const intersects =
          l.left < c.right && l.right > c.left && l.top < c.bottom && l.bottom > c.top;
        if (intersects) {
          overlaps.push(
            `${control.getAttribute('aria-label')} [${Math.round(c.left)},${Math.round(c.top)} ` +
              `${Math.round(c.width)}x${Math.round(c.height)}] covers text ` +
              `[${Math.round(l.left)},${Math.round(l.top)} ${Math.round(l.width)}x${Math.round(l.height)}]`
          );
        }
      }
    }
    return overlaps;
  });
}

test.describe('Code block controls (GH #62)', () => {
  test.setTimeout(120000);

  test('the controls do not cover the code, with and without line numbers', async ({
    launchInstance,
  }) => {
    const id = Date.now().toString();
    const name = `cb-controls-${id}`;
    const { window } = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(window, { timeout: 30000 });
    const sdId = await getFirstSdId(window);
    const title = `Controls ${id}`;
    const res = await cliRequest(getTestSocketPath(name), 'POST', '/cli/notes', {
      sdId,
      content: codeNoteMarkdown(title, 'javascript'),
    });
    expect(res.statusCode).toBe(200);

    await window.setViewportSize({ width: 900, height: 800 });
    const item = window.locator('[data-testid="note-list-item"]', { hasText: title });
    await expect(item).toBeVisible({ timeout: 30000 });
    await item.click();
    const pre = window.locator('.ProseMirror pre');
    await expect(pre).toBeVisible({ timeout: 15000 });
    await pre.hover();

    // The long first line really wraps (taller than two single rows)
    const code = window.locator('.ProseMirror pre code');
    await expect
      .poll(async () => (await code.boundingBox())?.height ?? 0, { timeout: 10000 })
      .toBeGreaterThan(80);

    await expect.poll(() => findOverlaps(window), { timeout: 10000 }).toEqual([]);
    await test.info().attach('code-block-controls', {
      body: await pre.screenshot(),
      contentType: 'image/png',
    });

    // With the line-number gutter
    await window.getByRole('button', { name: 'Toggle line numbers' }).click();
    await expect(window.locator('[data-testid="line-number-gutter"]')).toBeVisible();
    await expect.poll(() => findOverlaps(window), { timeout: 10000 }).toEqual([]);

    // Narrower window: more wrapping, same guarantee
    await window.setViewportSize({ width: 700, height: 800 });
    await expect.poll(() => findOverlaps(window), { timeout: 10000 }).toEqual([]);
  });
});
