import { createRequire } from 'module';
const require = createRequire(
  new URL('../../packages/desktop/package.json', import.meta.url),
);
const { chromium } = require('@playwright/test');
import { mkdirSync } from 'fs';

const OUTPUT = '/tmp/responsive-audit';
mkdirSync(OUTPUT, { recursive: true });

const viewports = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

const pages = [
  { name: 'home', path: '/' },
  { name: 'docs-guide', path: '/docs/guide/getting-started' },
];

const browser = await chromium.launch();

for (const vp of viewports) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.name === 'mobile' ? 2 : 1,
  });
  const page = await context.newPage();

  for (const pg of pages) {
    await page.goto(`http://localhost:4321${pg.path}`, { waitUntil: 'networkidle' });
    await page.screenshot({
      path: `${OUTPUT}/${pg.name}-${vp.name}.png`,
      fullPage: true,
    });
    console.log(`Captured: ${pg.name}-${vp.name}.png`);
  }

  await context.close();
}

await browser.close();
console.log(`\nAll screenshots saved to ${OUTPUT}/`);
