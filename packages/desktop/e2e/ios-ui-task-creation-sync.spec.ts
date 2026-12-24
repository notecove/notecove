/**
 * Full-Stack iOS UI → Desktop Task Sync E2E Test
 *
 * This test verifies the real user flow for iOS task creation:
 *   CreateTaskView (iOS UI) → TaskDataBridge.moveTaskToProject() → CRDT metadata →
 *   BackgroundSyncService.fullSync() → CRDT files on disk → Desktop import
 *
 * Unlike ios-desktop-full-stack-task-sync.spec.ts which tests programmatic task
 * creation (CRDTManager.createNewTask()), this test creates a task by interacting
 * with the actual iOS UI (tapping "New Task", typing a title, tapping "Create").
 *
 * How it works:
 *   1. xcodebuild runs CrossPlatformSyncTests/testCreateTaskViaUIForDesktopSync
 *   2. That XCUITest launches the real iOS app with --create-test-data
 *   3. TestDataSetup creates "Test Project Alpha" + writes test-data-complete.json
 *   4. The XCUITest navigates to "Test Project Alpha" and creates "UI Created Task" via UI
 *   5. BackgroundSyncService.fullSync() writes CRDT files (with isTask=true, projectId) to disk
 *   6. This test launches the desktop Electron app pointing at the same SD
 *   7. Verifies "UI Created Task" appears on desktop (requires CreateTaskView fix)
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

// xcodebuild + app startup + data creation + UI interaction + fullSync can take 5+ minutes.
test.setTimeout(600000);

const BUNDLE_ID = 'io.notecove.NoteCove';
// Absolute path: this test file lives in packages/desktop/e2e/, repo root is three levels up.
const IOS_PROJECT = join(__dirname, '..', '..', '..', 'packages', 'ios', 'NoteCove.xcodeproj');
const SIMULATOR_NAME = 'iPhone 17';
const XCTEST_TARGET = 'NoteCoveUITests/CrossPlatformSyncTests/testCreateTaskViaUIForDesktopSync';

let app: ElectronApplication;
let window: Page;
let userDataDir: string;
let simulatorUdid: string;
let sdPath: string;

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
      console.log(`[UI-Task] Using booted simulator: ${booted.name} (${booted.udid})`);
      return booted.udid;
    }
  }

  // Boot the preferred simulator
  for (const devices of Object.values(data.devices) as Array<
    Array<{ udid: string; name: string; state: string }>
  >) {
    const target = devices.find((d) => d.name === SIMULATOR_NAME);
    if (target) {
      console.log(`[UI-Task] Booting ${target.name} (${target.udid})...`);
      await execAsync(`xcrun simctl boot ${target.udid}`);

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
 */
async function getContainerPath(udid: string): Promise<string> {
  const { stdout } = await execAsync(`xcrun simctl get_app_container ${udid} ${BUNDLE_ID} data`);
  return stdout.trim();
}

test.beforeEach(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'notecove-e2e-ui-task-user-'));
});

test.afterEach(async () => {
  if (app) {
    await app.close().catch(() => {});
  }
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test.describe('Full-Stack: Real iOS UI task creation → Desktop sync', () => {
  test('task created via iOS CreateTaskView UI replicates to desktop', async () => {
    // Step 1: Find or boot the simulator.
    simulatorUdid = await getSimulatorUdid();

    // Step 2: Clean up stale SD data from previous runs.
    try {
      const prevContainer = await getContainerPath(simulatorUdid).catch(() => '');
      if (prevContainer) {
        const prevSdPath = join(prevContainer, 'Documents', 'notecove-test-storage');
        await rm(prevSdPath, { recursive: true, force: true });
        console.log(`[UI-Task] Cleaned stale SD at: ${prevSdPath}`);
      }
    } catch (_) {
      // No prior container — fresh start
    }

    // Step 3: Run the XCUITest that:
    //   - Launches the iOS app with --create-test-data (creates "Test Project Alpha")
    //   - Navigates the UI to "Test Project Alpha"
    //   - Taps "New Task", enters "UI Created Task", taps "Create"
    //   - Waits for BackgroundSyncService.fullSync() to write CRDT files
    // This exercises the real CreateTaskView → TaskDataBridge → CRDTManager path.
    console.log('[UI-Task] Running XCUITest to create task via iOS UI...');
    const xcodebuildCmd = [
      'xcodebuild test',
      `-project ${IOS_PROJECT}`,
      `-scheme NoteCove`,
      `-destination "platform=iOS Simulator,id=${simulatorUdid}"`,
      `-only-testing:${XCTEST_TARGET}`,
      `-quiet`,
    ].join(' ');

    console.log(`[UI-Task] $ ${xcodebuildCmd}`);

    try {
      await execAsync(xcodebuildCmd, {
        cwd: join(__dirname, '..', '..', '..'),
        maxBuffer: 50 * 1024 * 1024,
        timeout: 360000, // 6 minutes (longer due to UI interaction)
      });
      console.log('[UI-Task] XCUITest completed');
    } catch (err) {
      // xcodebuild may exit non-zero on warnings. Verify via marker file below.
      console.warn('[UI-Task] xcodebuild exited with non-zero code — checking marker file...');
    }

    // Step 4: Get the iOS app's container path AFTER xcodebuild.
    const containerPath = await getContainerPath(simulatorUdid);
    sdPath = join(containerPath, 'Documents', 'notecove-test-storage');
    const markerPath = join(sdPath, '.e2e', 'test-data-complete.json');

    console.log(`[UI-Task] iOS container: ${containerPath}`);
    console.log(`[UI-Task] SD path: ${sdPath}`);

    // Step 5: Verify TestDataSetup's completion marker (written when --create-test-data
    // finishes). This confirms "Test Project Alpha" was created successfully.
    console.log('[UI-Task] Checking for .e2e/test-data-complete.json marker...');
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
    console.log(`[UI-Task] Marker found: ${JSON.stringify(markerJson)}`);

    // Step 6: Launch the desktop Electron app pointing at the same SD.
    const mainPath = join(__dirname, '..', 'dist-electron', 'main', 'index.js');
    app = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        TEST_STORAGE_DIR: sdPath,
        INSTANCE_ID: 'desktop-ui-task-test',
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
    console.log(`[UI-Task] Desktop SD ID: ${sdId}`);

    // Step 8: Verify at least one project exists (created programmatically by TestDataSetup).
    await expect(async () => {
      const projects = await listProjects(window, sdId);
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 60000 });

    // Step 9: Verify "UI Created Task" appears in any project.
    // This task was created by tapping through the iOS UI (CreateTaskView).
    // It requires CreateTaskView to call moveTaskToProject() to set isTask=true
    // and projectId in CRDT metadata — without this fix, the task would be silently
    // rejected by importTask() with "missing required metadata (isTask or projectId)".
    // We search all projects since we navigated to the first cell (not specifically Alpha).
    await expect(async () => {
      const projects = await listProjects(window, sdId);
      let found = false;
      for (const project of projects) {
        const tasks = await listTasks(window, project.id);
        console.log(
          `[UI-Task] Tasks in project "${project.name}" (${tasks.length}): ${JSON.stringify(tasks.map((t) => t.title))}`
        );
        if (tasks.find((t) => t.title === 'UI Created Task')) {
          found = true;
          break;
        }
      }
      expect(found).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[UI-Task] ✅ iOS UI-created task "UI Created Task" is visible on desktop');
  });
});
