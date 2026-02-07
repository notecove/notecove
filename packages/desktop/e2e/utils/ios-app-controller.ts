/**
 * iOS App Controller for E2E Testing
 *
 * Controls the iOS app running in a simulator for cross-platform E2E tests.
 * Uses xcrun simctl for simulator control and file system inspection for verification.
 */

import { exec, spawn, ChildProcess } from 'child_process';
import { promisify } from 'util';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'fs/promises';
import { join } from 'path';

const execAsync = promisify(exec);

export interface iOSSimulator {
  udid: string;
  name: string;
  state: string;
  runtime: string;
}

export class iOSAppController {
  private simulatorUdid: string | null = null;
  private appProcess: ChildProcess | null = null;
  private sdPath: string;
  private bundleId = 'com.notecove.NoteCove';

  constructor(sdPath: string) {
    this.sdPath = sdPath;
  }

  /**
   * List available iOS simulators
   */
  async listSimulators(): Promise<iOSSimulator[]> {
    const { stdout } = await execAsync('xcrun simctl list devices -j');
    const data = JSON.parse(stdout);
    const simulators: iOSSimulator[] = [];

    for (const [runtime, devices] of Object.entries(data.devices)) {
      if (!Array.isArray(devices)) continue;
      for (const device of devices as Array<{ udid: string; name: string; state: string }>) {
        simulators.push({
          udid: device.udid,
          name: device.name,
          state: device.state,
          runtime,
        });
      }
    }

    return simulators;
  }

  /**
   * Find a booted iPhone simulator or boot one
   */
  async getOrBootSimulator(preferredName?: string): Promise<string> {
    const simulators = await this.listSimulators();

    // First, look for an already booted iPhone
    const booted = simulators.find(
      (s) => s.state === 'Booted' && s.name.includes('iPhone')
    );
    if (booted) {
      this.simulatorUdid = booted.udid;
      console.log(`[iOS] Using booted simulator: ${booted.name} (${booted.udid})`);
      return booted.udid;
    }

    // Find an iPhone simulator to boot
    const target =
      simulators.find((s) => preferredName && s.name === preferredName) ||
      simulators.find((s) => s.name.includes('iPhone 17')) ||
      simulators.find((s) => s.name.includes('iPhone'));

    if (!target) {
      throw new Error('No iPhone simulator found');
    }

    console.log(`[iOS] Booting simulator: ${target.name} (${target.udid})`);
    await execAsync(`xcrun simctl boot ${target.udid}`);
    this.simulatorUdid = target.udid;

    // Wait for boot to complete
    await this.waitForSimulatorReady();

    return target.udid;
  }

  /**
   * Wait for simulator to be ready
   */
  private async waitForSimulatorReady(timeoutMs = 60000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const { stdout } = await execAsync(
          `xcrun simctl spawn ${this.simulatorUdid} launchctl print system`
        );
        if (stdout.includes('state = running')) {
          console.log('[iOS] Simulator is ready');
          return;
        }
      } catch {
        // Ignore errors during boot
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error('Simulator boot timeout');
  }

  /**
   * Install the NoteCove app on the simulator
   */
  async installApp(): Promise<void> {
    if (!this.simulatorUdid) {
      throw new Error('No simulator selected');
    }

    // Build the app for simulator
    const projectDir = join(__dirname, '..', '..', '..', 'ios');
    console.log('[iOS] Building app for simulator...');

    try {
      await execAsync(
        `xcodebuild -scheme NoteCove -destination 'id=${this.simulatorUdid}' -derivedDataPath /tmp/notecove-e2e-build build`,
        { cwd: projectDir, maxBuffer: 50 * 1024 * 1024 }
      );
    } catch (error) {
      console.error('[iOS] Build failed:', error);
      throw error;
    }

    // Find the built app
    const appPath = '/tmp/notecove-e2e-build/Build/Products/Debug-iphonesimulator/NoteCove.app';
    if (!existsSync(appPath)) {
      throw new Error(`App not found at ${appPath}`);
    }

    // Install the app
    console.log('[iOS] Installing app...');
    await execAsync(`xcrun simctl install ${this.simulatorUdid} "${appPath}"`);
    console.log('[iOS] App installed');
  }

  /**
   * Launch the NoteCove app with a specific SD path
   */
  async launchApp(): Promise<void> {
    if (!this.simulatorUdid) {
      throw new Error('No simulator selected');
    }

    // Set up the SD path in the app's container
    await this.setupAppStorage();

    // Launch the app
    console.log('[iOS] Launching app...');
    await execAsync(
      `xcrun simctl launch ${this.simulatorUdid} ${this.bundleId}`
    );

    // Wait for app to start
    await new Promise((r) => setTimeout(r, 3000));
    console.log('[iOS] App launched');
  }

  /**
   * Set up storage directory access for the iOS app
   * Creates a symbolic link from the app's container to the shared SD path
   */
  private async setupAppStorage(): Promise<void> {
    if (!this.simulatorUdid) {
      throw new Error('No simulator selected');
    }

    // Get the app container path
    const { stdout } = await execAsync(
      `xcrun simctl get_app_container ${this.simulatorUdid} ${this.bundleId} data`
    );
    const containerPath = stdout.trim();

    // Create Documents/TestSD symlink to our shared SD path
    const documentsPath = join(containerPath, 'Documents');
    const testSdLink = join(documentsPath, 'TestSD');

    await mkdir(documentsPath, { recursive: true });

    // Remove existing link if present
    if (existsSync(testSdLink)) {
      await rm(testSdLink, { recursive: true, force: true });
    }

    // Create symlink to shared SD
    await execAsync(`ln -s "${this.sdPath}" "${testSdLink}"`);
    console.log(`[iOS] Linked SD path: ${testSdLink} -> ${this.sdPath}`);
  }

  /**
   * Terminate the app
   */
  async terminateApp(): Promise<void> {
    if (!this.simulatorUdid) return;

    try {
      await execAsync(
        `xcrun simctl terminate ${this.simulatorUdid} ${this.bundleId}`
      );
      console.log('[iOS] App terminated');
    } catch {
      // App might not be running
    }
  }

  /**
   * Trigger a UI action via accessibility (requires XCUITest)
   * For now, we'll use file-based simulation as a fallback
   */
  async triggerAction(action: 'refresh' | 'sync'): Promise<void> {
    // Send a notification to trigger refresh
    // This is a simplified approach - real UI automation would use XCUITest
    console.log(`[iOS] Triggering action: ${action}`);

    // Force the app to check for changes by touching the activity directory
    const activityDir = join(this.sdPath, 'activity');
    if (existsSync(activityDir)) {
      // Touch a marker file to trigger file system events
      const markerPath = join(activityDir, '.e2e-trigger');
      writeFileSync(markerPath, Date.now().toString());
    }

    // Wait a bit for the app to react
    await new Promise((r) => setTimeout(r, 2000));
  }

  /**
   * Check if a task exists in the iOS database
   * We check via the file system since we can't directly query the app
   */
  async taskExistsOnDisk(taskId: string): Promise<boolean> {
    const first = taskId.charAt(0).toLowerCase();
    const second = taskId.charAt(1).toLowerCase();
    const taskPath = join(this.sdPath, 'tasks', first, second, taskId);
    return existsSync(taskPath);
  }

  /**
   * Check if a task has been soft-deleted by reading CRDT metadata
   */
  async isTaskDeleted(taskId: string): Promise<boolean | null> {
    const first = taskId.charAt(0).toLowerCase();
    const second = taskId.charAt(1).toLowerCase();
    const taskPath = join(this.sdPath, 'tasks', first, second, taskId, 'logs');

    if (!existsSync(taskPath)) {
      return null; // Task doesn't exist
    }

    // We'd need to parse CRDT logs to check deleted state
    // For now, return null to indicate we need to check via the app
    return null;
  }

  /**
   * Get the iOS app's instance ID by reading from disk
   */
  async getInstanceId(): Promise<string | null> {
    if (!this.simulatorUdid) return null;

    try {
      const { stdout } = await execAsync(
        `xcrun simctl get_app_container ${this.simulatorUdid} ${this.bundleId} data`
      );
      const containerPath = stdout.trim();
      const instanceIdPath = join(containerPath, 'Library', 'Preferences', 'instance-id.txt');

      if (existsSync(instanceIdPath)) {
        return readFileSync(instanceIdPath, 'utf-8').trim();
      }
    } catch {
      // Ignore errors
    }
    return null;
  }

  /**
   * Take a screenshot of the simulator
   */
  async takeScreenshot(outputPath: string): Promise<void> {
    if (!this.simulatorUdid) {
      throw new Error('No simulator selected');
    }

    await execAsync(
      `xcrun simctl io ${this.simulatorUdid} screenshot "${outputPath}"`
    );
    console.log(`[iOS] Screenshot saved: ${outputPath}`);
  }

  /**
   * Clean up
   */
  async cleanup(): Promise<void> {
    await this.terminateApp();
  }
}

/**
 * Helper to wait for a condition with timeout
 */
export async function waitForCondition(
  condition: () => Promise<boolean>,
  timeoutMs = 30000,
  intervalMs = 500
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await condition()) {
      return true;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}
