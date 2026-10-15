/**
 * E2E Tests: code block line numbers stay aligned with wrapped lines (GH #39)
 *
 * The gutter has one number per logical line. When a long line wraps onto several
 * visual rows, the following numbers must move down so each sits next to the first
 * visual row of its own line (not bunched at the top of the block).
 *
 * Covered: short + long lines, narrow window, resize, typing, text zoom, a block with
 * a language (syntax highlighted) and without, and a second (minimal) window.
 */

import { test, expect, type Page } from './fixtures';
import { cliRequest, getFirstSdId, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

const LONG =
  'const veryLongLine = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation";';

function codeNoteMarkdown(title: string, language: string): string {
  return [
    `# ${title}`,
    '',
    '```' + language,
    'short one',
    '',
    LONG,
    '',
    '',
    'short three',
    LONG + ' ' + LONG,
    'short five',
    '```',
    '',
  ].join('\n');
}

/**
 * For each logical line: the top of its first visual row, and the top of its gutter number,
 * both relative to line 1 so line-height half-leading differences cancel out.
 */
async function measureAlignment(
  page: Page
): Promise<{ lineOffsets: number[]; gutterOffsets: number[] } | null> {
  return page.evaluate(() => {
    const code = document.querySelector<HTMLElement>('.ProseMirror pre code');
    const gutter = document.querySelector<HTMLElement>('[data-testid="line-number-gutter"]');
    // Missing while the editor remounts (e.g. the layout switches to tabs below 800px)
    if (!code || !gutter) return null;

    const text = code.textContent ?? '';
    const starts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);

    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const nodes: { node: Text; start: number }[] = [];
    let acc = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ node: n as Text, start: acc });
      acc += (n as Text).length;
    }
    const rowTop = (offset: number): number => {
      const hit = [...nodes].reverse().find((e) => e.start <= offset);
      if (!hit) throw new Error('offset out of range');
      const range = document.createRange();
      const local = offset - hit.start;
      range.setStart(hit.node, local);
      range.setEnd(hit.node, Math.min(local + 1, hit.node.length));
      return range.getClientRects()[0]?.top ?? Number.NaN;
    };

    // Blank lines have no text box to measure; they are checked indirectly through the
    // non-empty lines that follow them (a wrong blank-line height shifts those).
    const lineTops = starts.map((s) => (text[s] === '\n' || s >= text.length ? NaN : rowTop(s)));
    const gutterTops = Array.from(gutter.children).map((c) => c.getBoundingClientRect().top);
    return {
      lineOffsets: lineTops.map((t) => Math.round(t - lineTops[0]!)),
      gutterOffsets: gutterTops.map((t, i) =>
        Number.isNaN(lineTops[i]!) ? Number.NaN : Math.round(t - gutterTops[0]!)
      ),
    };
  });
}

async function expectAligned(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const measured = await measureAlignment(page);
        if (!measured) return 'not rendered yet';
        const { lineOffsets, gutterOffsets } = measured;
        if (lineOffsets.length !== gutterOffsets.length) return 'count mismatch';
        const diffs = lineOffsets
          .map((l, i) => Math.abs(l - gutterOffsets[i]!))
          .filter((d) => !Number.isNaN(d));
        const worst = diffs.length > 0 ? Math.max(...diffs) : Number.NaN;
        return worst <= 2 ? 'aligned' : `off by ${worst}: ${lineOffsets} vs ${gutterOffsets}`;
      },
      { timeout: 10000 }
    )
    .toBe('aligned');
}

async function openNoteWithNumbers(page: Page, title: string): Promise<void> {
  const item = page.locator('[data-testid="note-list-item"]', { hasText: title });
  await expect(item).toBeVisible({ timeout: 30000 });
  await item.click();
  const pre = page.locator('.ProseMirror pre');
  await expect(pre).toBeVisible({ timeout: 15000 });
  await pre.hover();
  await page.getByRole('button', { name: 'Toggle line numbers' }).click();
  await expect(page.locator('[data-testid="line-number-gutter"]')).toBeVisible();
}

test.describe('Code block line numbers with wrapped lines (GH #39)', () => {
  test.setTimeout(120000);

  for (const language of ['javascript', '']) {
    test(`numbers align with wrapped lines (${language || 'no language'})`, async ({
      launchInstance,
    }) => {
      const id = `${Date.now()}-${language || 'none'}`;
      const name = `cb-wrap-${id}`;
      const { window, app } = await launchInstance({ name, timeout: 60000 });
      await waitForEditorReady(window, { timeout: 30000 });
      const sdId = await getFirstSdId(window);
      const title = `Wrap ${id}`;
      const res = await cliRequest(getTestSocketPath(name), 'POST', '/cli/notes', {
        sdId,
        content: codeNoteMarkdown(title, language),
      });
      expect(res.statusCode).toBe(200);

      await window.setViewportSize({ width: 900, height: 800 });
      await openNoteWithNumbers(window, title);

      // Sanity: the long lines really wrap (block taller than 5 single rows)
      const measured = await measureAlignment(window);
      expect(measured).not.toBeNull();
      const lineOffsets = measured!.lineOffsets;
      expect(lineOffsets[5]! - lineOffsets[2]!).toBeGreaterThan(70);

      await expectAligned(window);

      // Resize narrower: more wrapping
      await window.setViewportSize({ width: 700, height: 800 });
      await expectAligned(window);

      // Typing into a short line keeps alignment
      await window.locator('.ProseMirror pre code').getByText('short five').click();
      await window.keyboard.press('End');
      await window.keyboard.type(' ' + 'word '.repeat(60));
      await expectAligned(window);

      // Text zoom
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(2);
      });
      await expectAligned(window);
    });
  }

  test('numbers align in a second (minimal) window', async ({ launchInstance }) => {
    const id = Date.now().toString();
    const name = `cb-wrap-win-${id}`;
    const inst = await launchInstance({ name, timeout: 60000 });
    await waitForEditorReady(inst.window, { timeout: 30000 });
    const sdId = await getFirstSdId(inst.window);
    const title = `Wrap Window ${id}`;
    await cliRequest(getTestSocketPath(name), 'POST', '/cli/notes', {
      sdId,
      content: codeNoteMarkdown(title, 'javascript'),
    });
    await openNoteWithNumbers(inst.window, title);

    const windowPromise = inst.app.waitForEvent('window', { timeout: 15000 });
    await inst.window.locator('[data-testid="note-list-item"]', { hasText: title }).dblclick();
    const second = await windowPromise;
    await second.waitForLoadState('domcontentloaded');
    await expect(second.locator('.ProseMirror pre')).toBeVisible({ timeout: 20000 });
    await expect(second.locator('[data-testid="line-number-gutter"]')).toBeVisible({
      timeout: 15000,
    });
    await expectAligned(second);
  });
});
