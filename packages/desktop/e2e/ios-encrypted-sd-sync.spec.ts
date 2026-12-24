/**
 * Encrypted storage directories between desktop and a real iOS app (simulator).
 *
 * iOS is driven by real XCUITests (CrossPlatformSyncTests/…EncryptedTestData…), which launch the
 * app with `--encrypted-test-data`: TestDataSetup creates an encrypted SD in the app container, or
 * attaches and unlocks one the host copied in, then creates projects, folders and notes in it.
 *
 *   1. iOS creates an encrypted SD. The key-free scanner finds no plaintext in it, and desktop
 *      attaches it with the passphrase and reads what iOS wrote.
 *   2. Desktop creates an encrypted SD with a note, iOS attaches it, adds its own items, and the
 *      result opens on desktop with both sides' content.
 *   3. An SD made by the admin CLI (`sd-encrypt`) attaches and unlocks on iOS, and iOS leaves it
 *      free of plaintext.
 *
 * See ADR/testing/ios-testing.md, ADR/testing/crdt-inspection.md, ADR/security/encryption-at-rest.md.
 */

import { test, expect } from './fixtures';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { listProjects } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import {
  attachEncryptedSd,
  createEncryptedSd,
  createNoteWithContent,
  expectNoPlaintextOnDisk,
  noteTitles,
} from './utils/encrypted-sd-helpers';

const execAsync = promisify(exec);

// xcodebuild + app startup + key derivation + data creation + fullSync can take minutes
test.setTimeout(900000);

const IOS_PROJECT = join(__dirname, '..', '..', 'ios', 'NoteCove.xcodeproj');
const FIXTURES = join(__dirname, '..', '..', 'ios', 'fixtures', 'encrypted-sd');
const IOS_PASSPHRASE = 'e2e-passphrase-ios'; // CrossPlatformSyncTests.encryptedPassphrase
const SD_DIR_NAME = 'NoteCoveEncrypted';
const XCTEST_BASE = 'NoteCoveUITests/CrossPlatformSyncTests';

async function bootedSimulatorUdid(): Promise<string> {
  // Several simulators may be booted (other worktrees); E2E_IOS_SIMULATOR_UDID picks this run's
  const requested = process.env['E2E_IOS_SIMULATOR_UDID'];
  if (requested !== undefined && requested !== '') return requested;
  const { stdout } = await execAsync('xcrun simctl list devices -j');
  const data = JSON.parse(stdout) as {
    devices: Record<string, Array<{ udid: string; name: string; state: string }>>;
  };
  for (const devices of Object.values(data.devices)) {
    const booted = devices.find((d) => d.state === 'Booted' && d.name.includes('iPhone'));
    if (booted) return booted.udid;
  }
  for (const devices of Object.values(data.devices)) {
    const target = devices.find((d) => d.name === 'iPhone 17');
    if (target) {
      await execAsync(`xcrun simctl bootstatus ${target.udid} -b`);
      return target.udid;
    }
  }
  throw new Error('No iPhone simulator available');
}

async function runXcTest(udid: string, testName: string, sdPath: string): Promise<void> {
  const cmd = [
    'xcodebuild test',
    `-project ${IOS_PROJECT}`,
    '-scheme NoteCove',
    `-destination "platform=iOS Simulator,id=${udid}"`,
    `-only-testing:${XCTEST_BASE}/${testName}`,
    '-quiet',
  ].join(' ');
  try {
    await execAsync(cmd, {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 480000,
      env: { ...process.env, TEST_RUNNER_E2E_SD_PATH: sdPath },
    });
  } catch {
    // xcodebuild can exit non-zero after the run; the marker decides
    console.warn(`[iOS-Enc] xcodebuild ${testName} exited non-zero, checking the marker`);
  }
}

interface Marker {
  completed: boolean;
  sdId: string;
  noteCount: number;
}

function readMarker(sdPath: string): Marker {
  const path = `${sdPath}.e2e.json`;
  if (!existsSync(path)) throw new Error(`iOS encrypted test data marker missing at ${path}`);
  return JSON.parse(readFileSync(path, 'utf-8')) as Marker;
}

test.describe('encrypted SD - desktop and a real iOS app', () => {
  let work: string;
  let udid: string;
  /** The folder iOS works in; the simulator app reads and writes host paths */
  let iosSd: string;

  test.beforeEach(async () => {
    work = mkdtempSync(join(tmpdir(), 'notecove-ios-enc-'));
    iosSd = join(work, 'ios', SD_DIR_NAME);
    mkdirSync(join(work, 'ios'), { recursive: true });
    udid = await bootedSimulatorUdid();
  });

  test.afterEach(() => {
    // An instance may still be flushing into its SD while the fixture shuts it down; a temp dir is
    // not worth failing the test over
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch (err) {
      console.warn(`[iOS-Enc] could not remove ${work}: ${String(err)}`);
    }
  });

  test('an SD created on iOS holds no plaintext and opens on desktop', async ({
    launchInstance,
  }) => {
    await runXcTest(udid, 'testCreateEncryptedTestDataForDesktopSync', iosSd);
    const marker = readMarker(iosSd);
    expect(marker.completed).toBe(true);

    // Key-free scan: the plaintext audit of an iOS-written SD. Names iOS gave its content must not appear
    await expectNoPlaintextOnDisk([iosSd], ['Test Project Alpha', 'Work'], {
      requireComplete: true,
      timeout: 5000,
    });

    // Desktop works on a copy, as it would after the sync service delivered the SD
    const copy = join(work, 'desktop', SD_DIR_NAME);
    cpSync(iosSd, copy, { recursive: true });
    const inst = await launchInstance({ name: 'ios-enc-created' });
    await waitForEditorReady(inst.window, { timeout: 20000 });
    const attached = await attachEncryptedSd(inst.window, {
      name: 'From iOS',
      path: copy,
      passphrase: IOS_PASSPHRASE,
    });
    expect(attached).toEqual({ status: 'attached', sdId: marker.sdId });

    await expect(async () => {
      const projects = await listProjects(inst.window, marker.sdId);
      expect(projects.map((p) => p.name)).toContain('Test Project Alpha');
    }).toPass({ timeout: 60000 });
  });

  test('a desktop-made SD attaches on iOS and the result opens on desktop', async ({
    launchInstance,
  }) => {
    const desk = await launchInstance({ name: 'ios-enc-desktop-origin' });
    await waitForEditorReady(desk.window, { timeout: 20000 });
    const created = await createEncryptedSd(desk.window, {
      name: SD_DIR_NAME,
      parentPath: join(work, 'desktop'),
      passphrase: IOS_PASSPHRASE,
    });
    const deskTitle = `Zq${Date.now().toString(36)}Xv`;
    await createNoteWithContent('ios-enc-desktop-origin', created.sdId, deskTitle, 'desktop body');

    // The sync service delivers the desktop SD to iOS
    cpSync(join(work, 'desktop', SD_DIR_NAME), iosSd, { recursive: true });
    await runXcTest(udid, 'testAttachEncryptedTestDataForDesktopSync', iosSd);

    const marker = readMarker(iosSd);
    expect(marker.completed).toBe(true);
    expect(marker.sdId).toBe(created.sdId);
    expect(marker.noteCount, 'iOS saw the desktop note and added its own').toBeGreaterThanOrEqual(
      3
    );

    await expectNoPlaintextOnDisk([iosSd], [deskTitle, 'desktop body', 'Test Project Alpha'], {
      requireComplete: true,
      timeout: 5000,
    });

    // iOS edits flow back: a second desktop opens the SD as iOS left it
    const back = join(work, 'back', SD_DIR_NAME);
    cpSync(iosSd, back, { recursive: true });
    const second = await launchInstance({ name: 'ios-enc-desktop-after' });
    await waitForEditorReady(second.window, { timeout: 20000 });
    expect(
      await attachEncryptedSd(second.window, {
        name: 'After iOS',
        path: back,
        passphrase: IOS_PASSPHRASE,
      })
    ).toEqual({ status: 'attached', sdId: created.sdId });
    await expect(async () => {
      expect(await noteTitles(second.window, created.sdId)).toContain(deskTitle);
      const projects = await listProjects(second.window, created.sdId);
      expect(projects.map((p) => p.name)).toContain('Test Project Alpha');
    }).toPass({ timeout: 60000 });
  });

  test('an SD made by the admin CLI attaches on iOS and stays free of plaintext', async () => {
    const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf-8')) as {
      passphrase: string;
    };
    // CrossPlatformSyncTests.testAttachAdminMadeEncryptedTestDataForDesktopSync hardcodes this passphrase
    expect(manifest.passphrase).toBe('ios sd fixture passphrase');
    cpSync(join(FIXTURES, 'admin-made'), iosSd, { recursive: true });

    await runXcTest(udid, 'testAttachAdminMadeEncryptedTestDataForDesktopSync', iosSd);

    expect(readMarker(iosSd).completed).toBe(true);
    await expectNoPlaintextOnDisk([iosSd], ['Test Project Alpha'], {
      requireComplete: true,
      timeout: 5000,
    });
  });
});
