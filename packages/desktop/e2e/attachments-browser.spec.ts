/**
 * E2E Tests: Attachments Browser
 *
 * The Attachments Browser is a separate window (Tools menu) that lists every
 * non-deleted attachment across storage directories, as a thumbnail grid or list,
 * with search, type/SD filters, sorting and open/jump-to-owner/export actions.
 */

import { test, expect } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join, resolve } from 'path';
import { tmpdir } from 'os';

// A real 1x1 PNG so thumbnail generation has something to decode
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createTestPDFBuffer(): Buffer {
  const pdfContent = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>
endobj
4 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
5 0 obj
<< /Length 44 >>
stream
BT
/F1 12 Tf
100 700 Td
(Test PDF) Tj
ET
endstream
endobj
xref
0 6
0000000000 65535 f
0000000009 00000 n
0000000058 00000 n
0000000115 00000 n
0000000262 00000 n
0000000341 00000 n
trailer
<< /Size 6 /Root 1 0 R >>
startxref
433
%%EOF
`;
  return Buffer.from(pdfContent, 'utf-8');
}

function tempFile(filename: string, content: string | Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'notecove-attach-browser-'));
  const filePath = join(dir, filename);
  writeFileSync(filePath, content);
  return filePath;
}

interface Fixture {
  imageId: string;
  pdfId: string;
  fileId: string;
  alphaNoteId: string;
  betaNoteId: string;
}

/** Alpha note: photo.png + report.pdf. Beta note: notes-archive.txt */
async function seedAttachments(page: Page): Promise<Fixture> {
  const sdId = await getFirstSdId(page);
  const { id: alphaNoteId } = await createNote(page, sdId, null, '');
  const { id: betaNoteId } = await createNote(page, sdId, null, '');
  // initialContent doesn't set the title, so set it explicitly (search matches the owner title)
  await page.evaluate(
    async ({ alphaNoteId, betaNoteId }) => {
      await window.electronAPI.note.updateTitle(alphaNoteId, 'Alpha Roadmap Note', 'Alpha');
      await window.electronAPI.note.updateTitle(betaNoteId, 'Beta Budget Note', 'Beta');
    },
    { alphaNoteId, betaNoteId }
  );
  const pdfPath = tempFile('report.pdf', createTestPDFBuffer());
  const txtPath = tempFile('notes-archive.txt', 'archive contents');

  return page.evaluate(
    async ({ sdId, alphaNoteId, betaNoteId, pdfPath, txtPath, png }) => {
      const api = window.electronAPI;
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await api.media.saveForNote(sdId, alphaNoteId, bytes, 'image/png', 'photo.png');
      const pdf = await api.attachment.addPdf('note', alphaNoteId, sdId, pdfPath);
      const file = await api.attachment.addFile('note', betaNoteId, sdId, txtPath, 'text/plain');
      return {
        imageId: image.attachmentId,
        pdfId: pdf.attachmentId,
        fileId: file.attachmentId,
        alphaNoteId,
        betaNoteId,
      };
    },
    { sdId, alphaNoteId, betaNoteId, pdfPath, txtPath, png: PNG_BASE64 }
  );
}

/** Open the browser through the real Tools menu item and return its page. */
async function openBrowser(electronApp: ElectronApplication): Promise<Page> {
  const windowPromise = electronApp.waitForEvent('window', { timeout: 15000 });
  await electronApp.evaluate(({ Menu }) => {
    const toolsMenu = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Tools');
    const item = toolsMenu?.submenu?.items.find((i) => i.label === 'Attachments Browser');
    if (!item) throw new Error('Tools > Attachments Browser menu item not found');
    item.click();
  });
  const browser = await windowPromise;
  await expect(browser.getByTestId('attachments-browser')).toBeVisible({ timeout: 15000 });
  return browser;
}

const cards = (p: Page) => p.getByTestId('attachment-card');

test.describe('Attachments Browser', () => {
  test('lists attachments of all types with thumbnails and the owner count', async ({
    page,
    electronApp,
  }) => {
    await waitForAppReady(page);
    await seedAttachments(page);
    const browser = await openBrowser(electronApp);

    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });
    await expect(browser.getByText('photo.png')).toBeVisible();
    await expect(browser.getByText('report.pdf')).toBeVisible();
    await expect(browser.getByText('notes-archive.txt')).toBeVisible();
    await expect(browser.getByText('3 attachments')).toBeVisible();

    // The image thumbnail actually renders (guards the thumbnail/image data-URL path)
    const thumb = browser.getByRole('img', { name: 'photo.png' });
    await expect(thumb).toBeVisible({ timeout: 15000 });
    await expect(thumb).toHaveAttribute('src', /^data:image\//);
  });

  test('search matches filename and owning note title', async ({ page, electronApp }) => {
    await waitForAppReady(page);
    await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    const search = browser.getByPlaceholder('Search attachments');

    await search.fill('archive');
    await expect(cards(browser)).toHaveCount(1, { timeout: 10000 });
    await expect(browser.getByText('notes-archive.txt')).toBeVisible();

    // Owner title: both photo.png and report.pdf belong to "Alpha Roadmap Note"
    await search.fill('roadmap');
    await expect(cards(browser)).toHaveCount(2, { timeout: 10000 });

    await search.fill('zzzznomatch');
    await expect(browser.getByText('No attachments match your search')).toBeVisible({
      timeout: 10000,
    });

    await search.fill('');
    await expect(cards(browser)).toHaveCount(3, { timeout: 10000 });
  });

  test('type filter and storage directory filter narrow the list', async ({
    page,
    electronApp,
  }) => {
    await waitForAppReady(page);
    await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    await browser.getByRole('button', { name: 'PDFs' }).click();
    await expect(cards(browser)).toHaveCount(1, { timeout: 10000 });
    await expect(browser.getByText('report.pdf')).toBeVisible();

    await browser.getByRole('button', { name: 'PDFs' }).click();
    await browser.getByRole('button', { name: 'Images' }).click();
    await expect(cards(browser)).toHaveCount(1, { timeout: 10000 });
    await expect(browser.getByText('photo.png')).toBeVisible();
    await browser.getByRole('button', { name: 'Images' }).click();
    await expect(cards(browser)).toHaveCount(3, { timeout: 10000 });

    // Selecting the (only) SD keeps everything; selecting nothing-matching would empty it
    const sdSelect = browser.getByLabel('Storage directory');
    const sdValue = await sdSelect.locator('option:not([value=""])').first().getAttribute('value');
    expect(sdValue).toBeTruthy();
    await sdSelect.selectOption(sdValue!);
    await expect(cards(browser)).toHaveCount(3, { timeout: 10000 });
  });

  test('sorting by name reorders and the direction toggle reverses it', async ({
    page,
    electronApp,
  }) => {
    await waitForAppReady(page);
    await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    await browser.getByLabel('Sort by').selectOption('name');
    // Default direction is descending
    await expect(cards(browser).first()).toContainText('report.pdf', { timeout: 10000 });

    await browser.getByRole('button', { name: 'Sort ascending' }).click();
    await expect(cards(browser).first()).toContainText('notes-archive.txt', { timeout: 10000 });
    await expect(cards(browser).last()).toContainText('report.pdf');
  });

  test('toggles between grid and list views', async ({ page, electronApp }) => {
    await waitForAppReady(page);
    await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    await browser.getByRole('button', { name: 'List view' }).click();
    await expect(browser.getByTestId('attachment-row')).toHaveCount(3, { timeout: 10000 });
    await expect(cards(browser)).toHaveCount(0);
    await expect(browser.getByText('Alpha Roadmap Note').first()).toBeVisible();

    await browser.getByRole('button', { name: 'Grid view' }).click();
    await expect(cards(browser)).toHaveCount(3, { timeout: 10000 });
  });

  test('Show owner opens the owning note in a new window', async ({ page, electronApp }) => {
    await waitForAppReady(page);
    const fixture = await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    const ownerWindow = electronApp.waitForEvent('window', { timeout: 15000 });
    await cards(browser)
      .filter({ hasText: 'notes-archive.txt' })
      .getByRole('button', { name: 'Show owner' })
      .click();
    const owner = await ownerWindow;

    // The window is created blank and navigates to the note route afterwards
    await expect
      .poll(() => owner.url(), { timeout: 15000 })
      .toContain(`noteId=${fixture.betaNoteId}`);
  });

  test('deleted attachments are hidden', async ({ page, electronApp }) => {
    await waitForAppReady(page);
    const fixture = await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    await page.evaluate(async (id) => window.electronAPI.attachment.deleteFile(id), fixture.fileId);

    // Searching for the deleted file's name must not find it (forces a fresh query)
    const search = browser.getByPlaceholder('Search attachments');
    await search.fill('archive');
    await expect(browser.getByText('No attachments match your search')).toBeVisible({
      timeout: 10000,
    });

    await search.fill('');
    await expect(cards(browser)).toHaveCount(2, { timeout: 10000 });
    await expect(browser.getByText('notes-archive.txt')).toHaveCount(0);
  });

  test('offers no reveal-in-folder or delete actions', async ({ page, electronApp }) => {
    await waitForAppReady(page);
    await seedAttachments(page);
    const browser = await openBrowser(electronApp);
    await expect(cards(browser)).toHaveCount(3, { timeout: 15000 });

    await expect(browser.getByRole('button', { name: /reveal|finder|delete|remove/i })).toHaveCount(
      0
    );
  });
});

/**
 * Opt-in: regenerates the website screenshot from demo data in an isolated profile.
 *   CAPTURE_WEBSITE_SCREENSHOT=1 pnpm exec playwright test e2e/attachments-browser.spec.ts \
 *     --project=desktop -g "website screenshot"
 */
test('captures the website screenshot', async ({ page, electronApp }) => {
  test.skip(process.env['CAPTURE_WEBSITE_SCREENSHOT'] !== '1', 'opt-in: rewrites a website asset');
  test.setTimeout(120000);

  await waitForAppReady(page);
  const sdId = await getFirstSdId(page);
  const sharp = (await import('sharp')).default;
  const swatch = (r: number, g: number, b: number): Promise<Buffer> =>
    sharp({ create: { width: 480, height: 360, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer();

  const notes: Record<string, string> = {};
  for (const title of ['Q3 Planning', 'Website Redesign', 'Trip Notes']) {
    const { id } = await createNote(page, sdId, null, '');
    await page.evaluate(
      async ({ id, title }) => window.electronAPI.note.updateTitle(id, title, title),
      { id, title }
    );
    notes[title] = id;
  }

  const images: [string, string, [number, number, number]][] = [
    ['Website Redesign', 'homepage-mockup.png', [99, 102, 241]],
    ['Website Redesign', 'color-palette.png', [244, 114, 182]],
    ['Trip Notes', 'lisbon-skyline.png', [251, 146, 60]],
    ['Trip Notes', 'beach-day.png', [56, 189, 248]],
    ['Q3 Planning', 'whiteboard-sketch.png', [74, 222, 128]],
  ];
  for (const [owner, name, [r, g, b]] of images) {
    const data = (await swatch(r, g, b)).toString('base64');
    await page.evaluate(
      async ({ sdId, noteId, data, name }) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        await window.electronAPI.media.saveForNote(sdId, noteId, bytes, 'image/png', name);
      },
      { sdId, noteId: notes[owner]!, data, name }
    );
  }

  const docs: [string, string, string][] = [
    ['Q3 Planning', 'q3-budget.pdf', 'pdf'],
    ['Q3 Planning', 'roadmap.pdf', 'pdf'],
    ['Trip Notes', 'flight-itinerary.pdf', 'pdf'],
    ['Website Redesign', 'brand-assets.zip', 'file'],
    ['Q3 Planning', 'team-offsite.txt', 'file'],
  ];
  for (const [owner, name, kind] of docs) {
    const filePath = tempFile(name, kind === 'pdf' ? createTestPDFBuffer() : 'demo');
    await page.evaluate(
      async ({ sdId, noteId, filePath, kind }) => {
        const api = window.electronAPI.attachment;
        if (kind === 'pdf') await api.addPdf('note', noteId, sdId, filePath);
        else await api.addFile('note', noteId, sdId, filePath, 'application/octet-stream');
      },
      { sdId, noteId: notes[owner]!, filePath, kind }
    );
  }

  const browser = await openBrowser(electronApp);
  await browser.setViewportSize({ width: 1180, height: 720 });
  await expect(cards(browser)).toHaveCount(10, { timeout: 20000 });
  // Wait for the image and PDF thumbnails (everything except the two generic files)
  await expect(browser.getByTestId('attachment-card').locator('img')).toHaveCount(8, {
    timeout: 30000,
  });
  await browser.waitForTimeout(500); // Visual stabilization for screenshot capture

  const out = resolve(
    __dirname,
    '..',
    '..',
    '..',
    'website',
    'public',
    'images',
    'screenshots',
    'desktop-attachments-browser.png'
  );
  await browser.screenshot({ path: out, type: 'png' });
});
