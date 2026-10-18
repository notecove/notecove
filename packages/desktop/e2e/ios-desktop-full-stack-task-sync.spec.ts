/**
 * Full-Stack iOS → Desktop Task Sync E2E Test
 *
 * Unlike ios-desktop-task-sync.spec.ts which simulates iOS by writing CRDT files
 * directly to disk, this test runs the ACTUAL iOS app via XCUITest. It exercises
 * the real iOS code path end-to-end:
 *
 *   CRDTManager.createNewTask() → ActivityLogger.recordActivity() → BackgroundSyncService.fullSync()
 *
 * How it works:
 *   1. xcodebuild runs CrossPlatformSyncTests/testCreateTestDataForDesktopSync
 *   2. That XCUITest launches the real iOS app with --create-test-data
 *   3. TestDataSetup.createTestData() calls CRDTManager.createProject() + createNewTask()
 *   4. TestDataSetup writes .e2e/test-data-complete.json to the app's SD directory
 *   5. The SD directory is accessible from macOS via the simulator container path
 *   6. This test launches the desktop Electron app pointing at the same SD
 *   7. Verifies "Alpha Test Task" (created by TestDataSetup) appears on desktop
 *
 * Note: This test runs xcodebuild which takes several minutes on the first run.
 * The iOS app must be buildable for the simulator.
 */

import { test, expect } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { _electron as electron } from 'playwright';
import { mkdtemp, rm, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';
import {
  getFirstSdId,
  listProjects,
  listTasks,
  getFirstWindow,
} from './cross-machine-sync-helpers';
import { waitForCondition } from './utils/ios-app-controller';

const execAsync = promisify(exec);

// xcodebuild + app startup + data creation + fullSync can easily take 5+ minutes.
test.setTimeout(600000);

const BUNDLE_ID = 'io.notecove.NoteCove';
// Absolute path: this test file lives in packages/desktop/e2e/, repo root is three levels up.
const IOS_PROJECT = join(__dirname, '..', '..', '..', 'packages', 'ios', 'NoteCove.xcodeproj');
const SIMULATOR_NAME = 'iPhone 17';
const XCTEST_TARGET = 'NoteCoveUITests/CrossPlatformSyncTests/testCreateTestDataForDesktopSync';

let app: ElectronApplication;
let window: Page;
let userDataDir: string;
let simulatorUdid: string;
let sdPath: string; // accessible from macOS host via container

/**
 * Get the UDID of a booted iPhone simulator, booting one if needed.
 */
async function getSimulatorUdid(): Promise<string> {
  const { stdout } = await execAsync('xcrun simctl list devices -j');
  const data = JSON.parse(stdout);

  for (const devices of Object.values(data.devices) as Array<
    Array<{ udid: string; name: string; state: string }>
  >) {
    const booted = devices.find((d) => d.state === 'Booted' && d.name.includes('iPhone'));
    if (booted) {
      console.log(`[Full-Stack] Using booted simulator: ${booted.name} (${booted.udid})`);
      return booted.udid;
    }
  }

  // Boot the preferred simulator
  for (const devices of Object.values(data.devices) as Array<
    Array<{ udid: string; name: string; state: string }>
  >) {
    const target = devices.find((d) => d.name === SIMULATOR_NAME);
    if (target) {
      console.log(`[Full-Stack] Booting ${target.name} (${target.udid})...`);
      await execAsync(`xcrun simctl boot ${target.udid}`);

      // Wait until booted
      await waitForCondition(
        async () => {
          const { stdout: s } = await execAsync('xcrun simctl list devices -j');
          const d = JSON.parse(s);
          for (const devs of Object.values(d.devices) as Array<
            Array<{ udid: string; state: string }>
          >) {
            const found = devs.find((dev) => dev.udid === target.udid);
            if (found?.state === 'Booted') return true;
          }
          return false;
        },
        120000,
        2000
      );

      return target.udid;
    }
  }

  throw new Error(`No simulator named "${SIMULATOR_NAME}" found`);
}

/**
 * Get the app's data container path on the macOS host.
 * The SD directory lives at <container>/Documents/shared-storage.
 */
async function getContainerPath(udid: string): Promise<string> {
  const { stdout } = await execAsync(`xcrun simctl get_app_container ${udid} ${BUNDLE_ID} data`);
  return stdout.trim();
}

/**
 * Ensure a simulator is booted. xcodebuild may shut it down after running tests.
 */
async function ensureSimulatorBooted(udid: string): Promise<void> {
  const { stdout } = await execAsync('xcrun simctl list devices -j');
  const data = JSON.parse(stdout);
  for (const devices of Object.values(data.devices) as Array<
    Array<{ udid: string; state: string }>
  >) {
    const device = devices.find((d) => d.udid === udid);
    if (device && device.state !== 'Booted') {
      console.log(`[Full-Stack] Simulator ${udid} is ${device.state}, re-booting...`);
      await execAsync(`xcrun simctl boot ${udid}`);
      await waitForCondition(
        async () => {
          const { stdout: s } = await execAsync('xcrun simctl list devices -j');
          const d = JSON.parse(s);
          for (const devs of Object.values(d.devices) as Array<
            Array<{ udid: string; state: string }>
          >) {
            if (devs.find((dev) => dev.udid === udid && dev.state === 'Booted')) return true;
          }
          return false;
        },
        120000,
        2000
      );
      console.log(`[Full-Stack] Simulator ${udid} re-booted`);
      return;
    }
  }
}

test.beforeEach(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'notecove-e2e-fullstack-user-'));
});

test.afterEach(async () => {
  if (app) {
    await app.close().catch(() => {});
  }
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test.describe('Full-Stack: Real iOS app → Desktop sync', () => {
  test('task created via real CRDTManager.createNewTask() replicates to desktop', async () => {
    // Step 1: Find or boot the simulator.
    simulatorUdid = await getSimulatorUdid();

    // Step 2: Clean up any stale SD data from previous runs.
    // Each xcodebuild run appends new CRDT data to the same SD directory without clearing it.
    // If not cleaned, the desktop would see multiple "Test Project Alpha" entries, and
    // listTasks(oldProjectId) would fail to find the task from the latest run.
    try {
      const prevContainer = await getContainerPath(simulatorUdid).catch(() => '');
      if (prevContainer) {
        const prevSdPath = join(prevContainer, 'Documents', 'notecove-test-storage');
        await rm(prevSdPath, { recursive: true, force: true });
        console.log(`[Full-Stack] Cleaned stale SD at: ${prevSdPath}`);
      }
    } catch (_) {
      // No prior container — fresh start
    }

    // Step 3: Run the XCUITest that launches the real iOS app with --create-test-data.
    // We run xcodebuild FIRST so that the app's data container is created/stable
    // before we query its path (xcodebuild may reinstall the app, creating a new container).
    // This exercises: CRDTManager.createNewTask() → CRDT log files on disk → fullSync()
    // → DB populated on iOS → .e2e/test-data-complete.json written to SD.
    console.log('[Full-Stack] Running XCUITest to create iOS test data...');
    const xcodebuildCmd = [
      'xcodebuild test',
      `-project ${IOS_PROJECT}`,
      `-scheme NoteCove`,
      `-destination "platform=iOS Simulator,id=${simulatorUdid}"`,
      `-only-testing:${XCTEST_TARGET}`,
      `-quiet`,
    ].join(' ');

    console.log(`[Full-Stack] $ ${xcodebuildCmd}`);

    try {
      await execAsync(xcodebuildCmd, {
        cwd: join(__dirname, '..', '..', '..'),
        maxBuffer: 50 * 1024 * 1024,
        timeout: 300000, // 5 minutes for xcodebuild
      });
      console.log('[Full-Stack] XCUITest completed');
    } catch (err) {
      // xcodebuild may exit non-zero even on test pass if there are warnings.
      // We verify success via the marker file below.
      console.warn('[Full-Stack] xcodebuild exited with non-zero code — checking marker file...');
    }

    // Step 4: Ensure the simulator is still booted (xcodebuild may have shut it down),
    // then get the iOS app's container directory. The --create-test-data path registers
    // the SD at Documents/notecove-test-storage (NOT /tmp which is isolated inside the simulator).
    await ensureSimulatorBooted(simulatorUdid);
    const containerPath = await getContainerPath(simulatorUdid);
    sdPath = join(containerPath, 'Documents', 'notecove-test-storage');
    const markerPath = join(sdPath, '.e2e', 'test-data-complete.json');

    console.log(`[Full-Stack] iOS container: ${containerPath}`);
    console.log(`[Full-Stack] SD path: ${sdPath}`);

    // Step 5: Verify the TestDataSetup completion marker exists.
    // TestDataSetup writes this after fullSync() completes, confirming tasks are on disk.
    console.log('[Full-Stack] Checking for .e2e/test-data-complete.json marker...');
    const markerFound = existsSync(markerPath);

    if (!markerFound) {
      const sdContents = existsSync(sdPath)
        ? await execAsync(`ls -la "${sdPath}"`)
            .then((r) => r.stdout)
            .catch(() => '(could not list)')
        : '(SD path does not exist)';
      throw new Error(
        `iOS test data creation marker missing. SD contents:\n${sdContents}\n\nCheck that the iOS app built successfully and TestDataSetup ran.`
      );
    }

    const markerJson = JSON.parse(await readFile(markerPath, 'utf-8'));
    console.log(`[Full-Stack] Marker found: ${JSON.stringify(markerJson)}`);

    // Step 6: Launch the desktop Electron app pointing at the same SD.
    const mainPath = join(__dirname, '..', 'dist-electron', 'main', 'index.js');
    app = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        TEST_STORAGE_DIR: sdPath,
        INSTANCE_ID: 'desktop-fullstack-test',
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
      },
      timeout: 60000,
    });

    window = await getFirstWindow(app);
    window.on('console', (msg) => console.log('[Desktop]:', msg.text()));
    await window.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window.waitForTimeout(2000);

    // Step 7: Find the SD that the desktop imported.
    const sdId = await getFirstSdId(window);
    console.log(`[Full-Stack] Desktop SD ID: ${sdId}`);

    // Step 8: Verify "Test Project Alpha" (created by TestDataSetup) appears on desktop.
    // This requires the desktop to have read the CRDT files from the iOS-created SD.
    await expect(async () => {
      const projects = await listProjects(window, sdId);
      const alpha = projects.find((p) => p.name === 'Test Project Alpha');
      expect(alpha).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Step 9: Verify tasks (created by CRDTManager.createNewTask() on iOS) appear.
    // TestDataSetup creates 15 tasks named "Alpha Test Task 1" through "Alpha Test Task 15".
    const projects = await listProjects(window, sdId);
    const alphaProject = projects.find((p) => p.name === 'Test Project Alpha')!;
    console.log(`[Full-Stack] Alpha project ID: ${alphaProject.id}`);

    await expect(async () => {
      const tasks = await listTasks(window, alphaProject.id);
      console.log(
        `[Full-Stack] Tasks in alpha project (${tasks.length}): ${JSON.stringify(tasks.map((t) => t.title))}`
      );
      const found = tasks.find((t) => t.title.startsWith('Alpha Test Task'));
      expect(found).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[Full-Stack] ✅ iOS-created tasks "Alpha Test Task N" are visible on desktop');
  });
});
