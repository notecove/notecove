/**
 * Shared E2E Test Fixtures
 *
 * Provides custom test fixtures that handle common setup/teardown tasks.
 * Use these fixtures by importing from this file instead of @playwright/test.
 *
 * Three tiers:
 *   1. Basic: `test` — provides electronApp, page, testUserDataDir
 *   2. Custom env: use `test.use({ extraEnv: { TEST_STORAGE_DIR: ... } })`
 *      or use the `storageDir` fixture for auto-created/cleaned storage dirs
 *   3. Multi-instance: use `launchInstance` fixture to spawn additional apps
 */

import { test as base, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync, existsSync, readdirSync, appendFileSync } from 'fs';
import { tmpdir, homedir } from 'os';

/** Path to the compiled Electron main process entry point */
export const MAIN_PATH = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

/**
 * Clear macOS saved application state for Electron apps.
 * This prevents the "unexpectedly quit" dialog from appearing.
 */
export function clearMacOSSavedState(): void {
  if (process.platform !== 'darwin') {
    return;
  }

  const savedStateDir = join(homedir(), 'Library', 'Saved Application State');

  if (!existsSync(savedStateDir)) {
    return;
  }

  // Find ALL electron-related saved state directories
  const electronPatterns = [/electron/i, /notecove/i];

  try {
    const entries = readdirSync(savedStateDir);
    for (const entry of entries) {
      const isElectronRelated = electronPatterns.some((pattern) => pattern.test(entry));
      if (isElectronRelated && entry.endsWith('.savedState')) {
        const fullPath = join(savedStateDir, entry);
        try {
          rmSync(fullPath, { recursive: true, force: true });
        } catch {
          // Ignore errors
        }
      }
    }
  } catch {
    // Ignore errors
  }
}

/**
 * Launch Electron with macOS saved state cleared.
 * Use this helper instead of electron.launch() directly to prevent
 * the "unexpectedly quit" dialog.
 */
export async function launchElectronClean(
  options: Parameters<typeof electron.launch>[0]
): Promise<ReturnType<typeof electron.launch>> {
  // Clear saved state before launching
  clearMacOSSavedState();

  // headless-ok: passthrough, callers supply the env (and nothing calls this today)
  return electron.launch(options);
}

/** Close an Electron app with a timeout to prevent hanging */
async function closeAppWithTimeout(app: ElectronApplication, timeoutMs = 5000): Promise<void> {
  // app.process() accesses Playwright internals that are cleaned up when the app closes.
  // If the test already called app.close() directly, this throws — catch it and skip.
  let proc: ReturnType<typeof app.process> | undefined;
  try {
    proc = app.process();
  } catch {
    // App already closed/disconnected — nothing to kill
  }
  try {
    await Promise.race([
      app.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), timeoutMs)),
    ]);
  } catch {
    // Force-kill the process so it doesn't linger and exhaust resources over a long CI run.
    proc?.kill('SIGKILL');
  }
}

/** Clean up a directory, ignoring errors */
function cleanupDir(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

/** A launched Electron instance with its window and data directory */
interface ElectronInstance {
  app: ElectronApplication;
  window: Page;
  userDataDir: string;
}

/**
 * Options for launching an additional Electron instance.
 */
interface LaunchInstanceOptions {
  /** Instance name used in temp dir naming and INSTANCE_ID env var */
  name?: string;
  /** Storage directory path. If not provided, uses the test's storageDir fixture */
  storageDir?: string;
  /**
   * Reuse an existing user data directory instead of creating a new one.
   * Use this when simulating an app restart with the same user data (e.g., welcome note resurrection tests).
   * The directory will NOT be cleaned up by the fixture (caller is responsible).
   */
  userDataDir?: string;
  /** Additional environment variables */
  env?: Record<string, string>;
  /** Launch timeout in ms (default: 120000). Applied to both electron.launch and firstWindow. */
  timeout?: number;
  /**
   * Whether to suppress the "Did You Know?" startup tip dialog (default: true).
   * Set to false only in tests that specifically test the dialog itself.
   */
  suppressStartupTips?: boolean;
}

/**
 * Extended test fixtures with automatic Electron app management
 */
interface TestFixtures {
  electronApp: ElectronApplication;
  page: Page;
  testUserDataDir: string;
  /** Auto-created storage directory, cleaned up after test */
  storageDir: string;
  /** Extra env vars merged into electronApp launch. Set via test.use({ extraEnv: {...} }) */
  extraEnv: Record<string, string>;
  /** Launch additional Electron instances for multi-instance tests */
  launchInstance: (options?: LaunchInstanceOptions) => Promise<ElectronInstance>;
}

/**
 * Custom test that provides electronApp, page, testUserDataDir, storageDir,
 * extraEnv, and launchInstance fixtures.
 */
/**
 * firstWindow can resolve while the window is still at about:blank. Specs that evaluate
 * immediately would then race the initial navigation ("Execution context was destroyed"),
 * so wait until the app document itself has started loading.
 */
async function waitForAppDocument(page: Page, timeout: number): Promise<void> {
  await page.waitForURL((url) => url.protocol !== 'about:', {
    waitUntil: 'domcontentloaded',
    timeout,
  });
}

export const test = base.extend<TestFixtures>({
  extraEnv: [{}, { option: true }],

  // eslint-disable-next-line no-empty-pattern
  testUserDataDir: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'notecove-e2e-'));
    await use(dir);
    cleanupDir(dir);
  },

  // eslint-disable-next-line no-empty-pattern
  storageDir: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'notecove-e2e-sd-'));
    await use(dir);
    cleanupDir(dir);
  },

  electronApp: async ({ testUserDataDir, extraEnv }, use) => {
    clearMacOSSavedState();

    const env: Record<string, string> = {
      ...process.env,
      NODE_ENV: 'test',
      E2E_HEADLESS: '1',
      E2E_SUPPRESS_STARTUP_TIPS: '1',
      ...extraEnv,
    } as Record<string, string>;

    const app = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env,
      timeout: 90000,
    });

    // Opt-in debugging aid: E2E_APP_LOG=/path/to/file captures the main process stdout/stderr
    const appLog = process.env['E2E_APP_LOG'];
    if (appLog) {
      const append = (d: Buffer): void => appendFileSync(appLog, d);
      app.process().stdout?.on('data', append);
      app.process().stderr?.on('data', append);
    }

    await use(app);

    await closeAppWithTimeout(app);
    clearMacOSSavedState();
  },

  page: async ({ electronApp }, use) => {
    // Keep below the global 90s test timeout so a slow launch surfaces as a
    // firstWindow timeout, not a generic "test timeout while setting up page".
    const page = await electronApp.firstWindow({ timeout: 60000 });
    await waitForAppDocument(page, 60000);
    await use(page);
  },

  // eslint-disable-next-line no-empty-pattern
  launchInstance: async ({}, use) => {
    const instances: Array<ElectronInstance & { _skipCleanup: boolean }> = [];
    let instanceCounter = 0;

    const launcher = async (options: LaunchInstanceOptions = {}): Promise<ElectronInstance> => {
      instanceCounter++;
      const name = options.name ?? `instance-${instanceCounter}`;
      // If userDataDir is provided, reuse it (e.g., for app-restart tests).
      // Otherwise create a fresh temp dir. Reused dirs are NOT cleaned up by the fixture.
      const isReusingDir = !!options.userDataDir;
      const userDataDir =
        options.userDataDir ?? mkdtempSync(join(tmpdir(), `notecove-e2e-${name}-`));

      clearMacOSSavedState();

      // The CLI socket (~/Library/Application Support/Notecove/sockets/<instance>.sock) is
      // shared by every Electron process on the machine, so two workers launching the same
      // name concurrently collide (listen EEXIST -> app quits during startup). Suffix with
      // the worker's parallel index; stable within a worker so restarts keep the same id,
      // and unchanged for worker 0 / serial runs.
      const parallelIndex = Number(process.env['TEST_PARALLEL_INDEX'] ?? '0');
      const instanceId = parallelIndex > 0 ? `${name}-w${parallelIndex}` : name;

      const suppressTips = options.suppressStartupTips !== false;
      const env: Record<string, string> = {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        INSTANCE_ID: instanceId,
        ...(suppressTips && { E2E_SUPPRESS_STARTUP_TIPS: '1' }),
        ...options.env,
      } as Record<string, string>;

      if (options.storageDir) {
        env['TEST_STORAGE_DIR'] = options.storageDir;
      }

      // Default budget covers parallel multi-instance launches under contention;
      // callers can override via options.timeout if they need more headroom.
      const launchTimeout = options.timeout ?? 120000;
      const app = await electron.launch({
        args: [MAIN_PATH, `--user-data-dir=${userDataDir}`],
        env,
        timeout: launchTimeout,
      });

      // firstWindow can take as long as the process spawn itself under load,
      // especially in multi-instance tests running in parallel. Tie it to the
      // same budget the test allocated for launching.
      const window = await app.firstWindow({ timeout: launchTimeout });
      await waitForAppDocument(window, launchTimeout);
      const instance: ElectronInstance = { app, window, userDataDir };
      instances.push({ ...instance, _skipCleanup: isReusingDir });
      return instance;
    };

    await use(launcher);

    // Cleanup all launched instances
    for (const inst of instances) {
      await closeAppWithTimeout(inst.app);
      if (!inst._skipCleanup) {
        cleanupDir(inst.userDataDir);
      }
    }
    clearMacOSSavedState();
  },
});

export { expect } from '@playwright/test';
export { _electron as electron } from '@playwright/test';
export type { Page, ElectronApplication } from '@playwright/test';
