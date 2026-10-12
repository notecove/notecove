/**
 * Accessibility audit of the built website (GitHub #29, WCAG 2.2 AA).
 *
 * Serves `dist/` locally and scans every built page with axe-core, in light and dark color
 * schemes at mobile and desktop widths. Exits non-zero when any violation is found.
 *
 *   pnpm --filter @notecove/website build && node website/scripts/a11y-audit.mjs
 *
 * Set A11Y_REPORT_FILE=/path.jsonl to also dump every violation as JSON for triage.
 * Playwright and axe come from the desktop package (as in responsive-audit.mjs).
 */

import { createRequire } from 'module';
import { createServer } from 'http';
import { readFileSync, existsSync, statSync, readdirSync, appendFileSync } from 'fs';
import { join, extname, resolve, relative } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(new URL('../../packages/desktop/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'desktop', width: 1440, height: 900 },
];
const SCHEMES = ['light', 'dark'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

/** `dist/docs/x/index.html` -> `/docs/x/` */
const routes = walk(DIST)
  .filter((f) => f.endsWith('.html'))
  .map((f) => '/' + relative(DIST, f).replace(/index\.html$/, '').replace(/\.html$/, ''))
  .sort();

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(DIST, path);
  if (!file.startsWith(DIST)) return res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file) && existsSync(file + '.html')) file += '.html';
  if (!existsSync(file)) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const failures = [];
const reportFile = process.env.A11Y_REPORT_FILE;

for (const scheme of SCHEMES) {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: scheme,
    });
    const page = await context.newPage();
    for (const route of routes) {
      const label = `${route} [${scheme}, ${vp.name}]`;
      await page.goto(base + route, { waitUntil: 'load' });
      // let transitions settle so blended colors are not reported
      await page.waitForTimeout(300);
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      for (const v of violations) {
        const nodes = v.nodes.map((n) => n.target.join(' ')).slice(0, 5);
        failures.push(`${label}\n  ${v.id} (${v.impact}): ${v.help}\n    ${nodes.join('\n    ')}`);
        if (reportFile) {
          appendFileSync(reportFile, JSON.stringify({ label, rule: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target, summary: (n.failureSummary ?? '').slice(0, 300) })) }) + '\n');
        }
      }
    }
    await context.close();
  }
}

await browser.close();
server.close();

console.log(`Scanned ${routes.length} pages x ${SCHEMES.length} schemes x ${VIEWPORTS.length} viewports`);
if (failures.length > 0) {
  console.error(`\n${failures.length} violation group(s):\n\n${failures.join('\n\n')}`);
  process.exit(1);
}
console.log('No accessibility violations.');
