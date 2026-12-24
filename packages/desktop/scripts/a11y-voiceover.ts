/**
 * VoiceOver audit for key flows (GitHub issue #29, WCAG 4.1.2 / 4.1.3).
 *
 * macOS only, local and opt-in: it drives the real VoiceOver (taking over speech and keyboard
 * focus on this machine) via Guidepup and reads back what VoiceOver says. It is part of the
 * prerelease checklist and is deliberately NOT part of `pnpm test` or CI.
 *
 * One-time setup:  npx @guidepup/setup   (enables VoiceOver automation; needs admin approval)
 * Run:             pnpm --filter @notecove/desktop a11y:voiceover   (after `pnpm build`)
 *
 * Every flow asserts that VoiceOver's spoken phrases contain expected role/name/state text.
 * The full log is written to a11y-voiceover.log in the OS temp dir for review.
 */

import { voiceOver } from '@guidepup/guidepup';
import { _electron as electron, type Page } from '@playwright/test';
import { execFileSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { createInterface } from 'readline/promises';

const MAIN_PATH = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

interface Failure {
  flow: string;
  message: string;
}

const failures: Failure[] = [];
/** pid of the NoteCove Electron process; every VoiceOver step verifies it is still frontmost */
let targetPid = 0;

const WARNING = `
About to drive the real VoiceOver on this Mac. Before continuing:

  * Turn on Do Not Disturb and quit/hide chat and mail apps. VoiceOver reads whatever is
    frontmost aloud, and the transcript log would contain it.
  * Close any NoteCove instance of your own (dev or installed).
  * Keystrokes are sent system-wide, so another app taking focus would receive them. The script
    aborts if NoteCove stops being frontmost, but do not rely on that alone.
  * Do not touch the keyboard or mouse until it finishes; doing so breaks the checks.
`;

async function confirmStart(): Promise<void> {
  console.log(WARNING);
  if (process.env['A11Y_VO_YES'] === '1') return;
  if (!process.stdin.isTTY) {
    console.error('No terminal to confirm with; set A11Y_VO_YES=1 to skip the prompt.');
    process.exit(2);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('Press Enter to continue (Ctrl+C to cancel) ');
  rl.close();
}

/** Make the NoteCove process frontmost and wait (up to ~5s) until macOS agrees. */
async function bringToFront(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    execFileSync('osascript', [
      '-e',
      `tell application "System Events" to set frontmost of (first process whose unix id is ${String(targetPid)}) to true`,
    ]);
    await new Promise((r) => setTimeout(r, 500));
    try {
      assertFrontmost();
      return;
    } catch {
      // try again
    }
  }
  assertFrontmost();
}

/** Throws unless the NoteCove process is the frontmost app (guards against stray keystrokes). */
function assertFrontmost(): void {
  const front = execFileSync(
    'osascript',
    [
      '-e',
      'tell application "System Events" to get unix id of first process whose frontmost is true',
    ],
    { encoding: 'utf8' }
  ).trim();
  if (front !== String(targetPid)) {
    throw new Error(
      `NoteCove is not frontmost (frontmost pid ${front}, expected ${String(targetPid)}); aborting`
    );
  }
}
const transcript: string[] = [];

const MAX_TRAVERSE_STEPS = 300;

/**
 * Walk the page with VoiceOver's own item navigation, starting at the element with keyboard focus,
 * and return every phrase spoken. Passive announcements after DOM focus changes are invisible to
 * Guidepup and DOM focus() does not reliably reach the accessibility tree, so the checks run
 * against what VoiceOver says while it walks the real tree.
 */
async function traverse(label: string, maxSteps: number): Promise<string[]> {
  assertFrontmost();
  // Leave any text the cursor is "inside" (e.g. the title bar, which VoiceOver reads by letter)
  await voiceOver.stopInteracting().catch(() => undefined);
  await voiceOver.perform(voiceOver.keyboardCommands.moveCursorToKeyboardFocus);
  const phrases: string[] = [await voiceOver.lastSpokenPhrase()];
  for (let i = 0; i < maxSteps; i++) {
    assertFrontmost();
    await voiceOver.next();
    // Give VoiceOver a moment to speak; fall back to the item's text if the phrase is blank
    await new Promise((r) => setTimeout(r, 200));
    const phrase = (await voiceOver.lastSpokenPhrase()) || (await voiceOver.itemText());
    if (/has no windows/i.test(phrase)) {
      throw new Error(`VoiceOver is on an app with no windows ("${phrase}")`);
    }
    // VoiceOver wraps around at the end of the window; stop once we are back at the start
    if (i > 10 && phrase === phrases[0]) break;
    phrases.push(phrase);
    // Note: never interact into the note editor. That switches VoiceOver to character-by-character
    // text editing and traps the cursor there. next() steps over it as one item.
    // Single letters in a row means the cursor is stuck spelling the window title
    if (
      phrases.length >= 8 &&
      phrases.slice(-8).every((p) => p.trim().length >= 1 && p.trim().length <= 2)
    ) {
      throw new Error(
        `${label}: VoiceOver is spelling single letters (${phrases.slice(-8).join(',')}); the cursor is in the title bar, not the page`
      );
    }
  }
  transcript.push(`--- ${label}: ${String(phrases.length)} items ---`, ...phrases);
  return phrases;
}

function check(flow: string, phrases: string[], pattern: RegExp, description: string): void {
  const hit = phrases.find((p) => pattern.test(p));
  if (hit !== undefined) {
    transcript.push(`  ok [${flow}] ${description}: "${hit}"`);
  } else {
    transcript.push(`  FAIL [${flow}] ${description}: never heard ${String(pattern)}`);
    failures.push({ flow, message: `never heard ${description} (${String(pattern)})` });
  }
}

async function flowMainWindow(page: Page): Promise<void> {
  const hasTask = (await page.locator('[role="checkbox"][aria-label^="Task,"]').count()) > 0;
  // Anchor the cursor in the page: nothing is focused after launch, so VoiceOver would start in
  // the title bar. This first DOM focus does reach the accessibility tree.
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .locator('[aria-expanded]')
    .first()
    .focus();
  await new Promise((r) => setTimeout(r, 1000));
  const phrases = await traverse('main window', MAX_TRAVERSE_STEPS);
  check('folder tree', phrases, /(expanded|collapsed)/i, 'expand/collapse state on a toggle');
  check(
    'open note',
    phrases,
    /Note editor.*text entry area/i,
    'editor named "Note editor" as a text entry area'
  );
  // VoiceOver reads the editor as a single text entry area and cannot be driven inside it without
  // trapping the cursor, so task items are covered by the aria-tree e2e tests and manual checklist
  transcript.push(
    `  skip [task toggle] items inside the editor are manual-checklist only (${hasTask ? 'task present' : 'no task'})`
  );
  const syncText = (await page.locator('[role="status"]').allInnerTexts()).join(' ').trim();
  if (syncText.length === 0) {
    transcript.push('  skip [sync status] status regions are empty while idle (silent by design)');
  } else {
    check(
      'sync status',
      phrases,
      new RegExp(syncText.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
      `status text "${syncText.slice(0, 40)}"`
    );
  }
}

async function flowDialog(
  page: Page,
  app: Awaited<ReturnType<typeof electron.launch>>
): Promise<void> {
  assertFrontmost();
  await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()
      ?.items.find((i) => i.label === 'NoteCove')
      ?.submenu?.items.find((i) => i.label === 'Settings...');
    item?.click();
  });
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await new Promise((r) => setTimeout(r, 1000));
  // Real Tab keypress inside the modal so the accessibility tree reports focus within the dialog
  await voiceOver.press('Tab');
  await new Promise((r) => setTimeout(r, 500));
  // Focus lands on the first control; the dialog title sits just before it, so look backwards
  await voiceOver.perform(voiceOver.keyboardCommands.moveCursorToKeyboardFocus);
  const before: string[] = [await voiceOver.lastSpokenPhrase()];
  for (let i = 0; i < 4; i++) {
    assertFrontmost();
    await voiceOver.previous();
    await new Promise((r) => setTimeout(r, 200));
    before.push((await voiceOver.lastSpokenPhrase()) || (await voiceOver.itemText()));
  }
  transcript.push('--- settings dialog (backwards from first focus) ---', ...before);
  check(
    'dialog',
    before,
    /(heading level 2 Settings|Settings dialog|dialog.*Settings)/i,
    'dialog titled "Settings" announced as heading or dialog name'
  );
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
}

async function main(): Promise<void> {
  if (process.platform !== 'darwin') {
    console.error(
      'a11y:voiceover runs on macOS only. See ADR/testing/accessibility.md for the manual NVDA/Narrator/Orca checklist.'
    );
    process.exit(2);
  }

  await confirmStart();

  const userDataDir = mkdtempSync(join(tmpdir(), 'notecove-vo-'));
  const storageDir = mkdtempSync(join(tmpdir(), 'notecove-vo-sd-'));
  const app = await electron.launch({
    args: [MAIN_PATH, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      // Not NODE_ENV=test: test mode keeps windows hidden, and VoiceOver needs a real one
      NODE_ENV: 'production',
      E2E_SUPPRESS_STARTUP_TIPS: '1',
      // Skips profile picker/legal/onboarding with an isolated storage dir, but (unlike
      // NODE_ENV=test) still shows windows
      TEST_STORAGE_DIR: storageDir,
      TEST_DB_PATH: join(userDataDir, 'notecove.db'),
      E2E_SKIP_LEGAL: '1',
      NOTECOVE_SKIP_MAC_SHORTCUTS_COMPANION: '1',
    } as Record<string, string>,
    timeout: 90000,
  });

  try {
    const page = await app.firstWindow();
    await page.getByRole('main', { name: 'Main editor' }).waitFor({ timeout: 30000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.focus());

    // A helper process (e.g. NoteCoveMacShortcuts) can steal focus; make the Electron app
    // frontmost by pid so VoiceOver attaches to the right window
    const pid = app.process().pid;
    targetPid = pid ?? 0;
    await voiceOver.start();
    // Starting VoiceOver can hand focus back to the terminal, so activate only afterwards
    await bringToFront();

    await flowMainWindow(page);
    await flowDialog(page, app);
  } finally {
    writeFileSync(join(tmpdir(), 'a11y-voiceover.log'), transcript.join('\n'));
    await voiceOver.stop().catch(() => undefined);
    await app.close().catch(() => undefined);
    rmSync(userDataDir, { recursive: true, force: true });
    rmSync(storageDir, { recursive: true, force: true });
  }

  const logPath = join(tmpdir(), 'a11y-voiceover.log');
  writeFileSync(logPath, transcript.join('\n'));
  console.log(`VoiceOver transcript: ${logPath}`);
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL [${f.flow}] ${f.message}`);
    process.exit(1);
  }
  console.log('VoiceOver audit passed.');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
