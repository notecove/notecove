/**
 * E2E: startup with a storage directory that is missing or was migrated (GH #42)
 *
 * Converting an SD to an encrypted copy leaves the old folder frozen (MIGRATED_TO). A profile
 * that still points at it used to abort app init (SdFrozenError while writing the profile
 * presence file), so NoteCove never opened. A deleted folder was silently re-created empty.
 * Now neither happens: the user is asked what to do (answered here via E2E_SD_PROBLEM_ANSWER).
 */

import { test, expect, electron } from './fixtures';
import { resolve, join } from 'path';
import { existsSync } from 'fs';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { createNoteWithContent, inspectSdPath, noteTitles } from './utils/encrypted-sd-helpers';

type Variant = 'frozen' | 'deleted';

test.describe('Startup with a missing or migrated storage directory (GH #42)', () => {
  test.setTimeout(180000);

  for (const variant of ['frozen', 'deleted'] as const satisfies readonly Variant[]) {
    test(`relaunch with a ${variant} storage directory still starts`, async ({
      launchInstance,
    }) => {
      const sd = await mkdtemp(join(tmpdir(), 'nc-sdrec-sd-'));
      const userData = await mkdtemp(join(tmpdir(), 'nc-sdrec-ud-'));
      const replacement = await mkdtemp(join(tmpdir(), 'nc-sdrec-new-'));
      const name = `sdrec-${variant}-${Date.now()}`;

      const first = await launchInstance({ name, storageDir: sd, userDataDir: userData });
      await waitForEditorReady(first.window, { timeout: 30000 });
      await first.app.close();

      if (variant === 'frozen') {
        await writeFile(
          join(sd, 'MIGRATED_TO'),
          JSON.stringify({
            version: 1,
            targetSdId: 'newsdid',
            direction: 'encrypt',
            at: Date.now(),
          })
        );
      } else {
        await rm(sd, { recursive: true, force: true });
      }

      const app = await electron.launch({
        args: [resolve(__dirname, '../dist-electron/main/index.js'), `--user-data-dir=${userData}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          E2E_HEADLESS: '1',
          INSTANCE_ID: name,
          E2E_SUPPRESS_STARTUP_TIPS: '1',
          TEST_STORAGE_DIR: sd,
          E2E_SD_PROBLEM_ANSWER: 'skip',
          // Deleted case: the only SD is gone, so the user is asked for a folder to continue with
          E2E_NO_SD_FOLDER: replacement,
        } as Record<string, string>,
      });
      const output: string[] = [];
      app.process().stdout?.on('data', (d) => output.push(String(d)));
      app.process().stderr?.on('data', (d) => output.push(String(d)));

      try {
        // A window opens (init was not aborted)
        const window = await app.firstWindow();
        await window.waitForLoadState('domcontentloaded');
        expect(output.join('')).not.toContain('Failed to initialize app');
        expect(output.join('')).not.toContain('SdFrozenError');
        expect(output.join('')).not.toContain('Could not write presence');
        if (variant === 'frozen') {
          // Loaded read-only: the existing migrated banner takes over
          await waitForEditorReady(window, { timeout: 30000 });
        } else {
          // The app opens on the folder the user chose; the old path is never re-created
          await waitForEditorReady(window, { timeout: 30000 });
          expect(existsSync(sd)).toBe(false);
          expect(existsSync(join(replacement, 'folders'))).toBe(true);
        }
      } finally {
        await app.close().catch(() => undefined);
        await rm(sd, { recursive: true, force: true });
        await rm(userData, { recursive: true, force: true });
        await rm(replacement, { recursive: true, force: true });
      }
    });
  }
});

test.describe('Startup: choosing the encrypted copy of a migrated SD (GH #42)', () => {
  test.setTimeout(180000);

  test('attaching it from the Settings prompt accepts the passphrase and loads its content', async ({
    launchInstance,
  }) => {
    const sd = await mkdtemp(join(tmpdir(), 'nc-sdenc-sd-'));
    const userData = await mkdtemp(join(tmpdir(), 'nc-sdenc-ud-'));
    const replacement = await mkdtemp(join(tmpdir(), 'nc-sdenc-new-'));
    const baseName = `sdenc-${Date.now()}`;
    const PASSPHRASE = 'e2e startup recovery passphrase';
    const title = `Recovered-${Date.now().toString(36)}`;

    // The profile under test: its own record of `sd` is plain and never learns of the
    // conversion below, matching a profile that pointed at the SD before it was converted
    // to encrypted elsewhere (e.g. on another device).
    const target = await launchInstance({
      name: `${baseName}-target`,
      storageDir: sd,
      userDataDir: userData,
    });
    await waitForEditorReady(target.window, { timeout: 30000 });
    await target.app.close();

    // A separate instance performs the real conversion: `sd` is left frozen with a MIGRATED_TO
    // marker, and a genuine encrypted sibling `<sd> (encrypted)` is created next to it.
    const setupName = `${baseName}-setup`;
    const setup = await launchInstance({ name: setupName, storageDir: sd });
    await waitForEditorReady(setup.window, { timeout: 30000 });
    const [originalSd] = await setup.window.evaluate(() => window.electronAPI.sd.list());
    await createNoteWithContent(setupName, originalSd.id, title, 'recovered content');
    await setup.window.evaluate((o) => window.electronAPI.sd.encrypt(o), {
      sdId: originalSd.id,
      targetPath: `${sd} (encrypted)`,
      name: 'Recovered',
      passphrase: PASSPHRASE,
    });
    await setup.app.close();

    // Relaunch the original profile. It should offer to switch to the encrypted copy, then
    // (GH #42's unresolved step) prompt for its passphrase via the Settings "Add Storage
    // Space" dialog once the window is open.
    const relaunched = await launchInstance({
      name: `${baseName}-target`,
      storageDir: sd,
      userDataDir: userData,
      env: {
        E2E_SD_PROBLEM_ANSWER: 'use-encrypted',
        E2E_NO_SD_FOLDER: replacement,
      },
    });
    const page = relaunched.window;

    try {
      await waitForEditorReady(page, { timeout: 30000 });

      await expect(
        page.getByText('This Storage Space is encrypted. Enter its passphrase to add it.')
      ).toBeVisible({ timeout: 15000 });
      await page.getByLabel('Passphrase').fill(PASSPHRASE);
      await page.getByRole('button', { name: 'Add' }).click();
      await expect(page.getByRole('dialog', { name: 'Add Storage Space' })).not.toBeVisible({
        timeout: 15000,
      });

      const encInfo = await inspectSdPath(page, `${sd} (encrypted)`);
      expect(encInfo.isSd && encInfo.encrypted).toBe(true);
      expect(encInfo.sdId).toBeTruthy();
      await expect.poll(() => noteTitles(page, encInfo.sdId as string)).toContain(title);

      // A normal subsequent launch of the same profile: the encrypted SD is now properly
      // registered, so this should load its content straight away with no further prompt.
      await relaunched.app.close().catch(() => undefined);
      const again = await launchInstance({
        name: `${baseName}-target`,
        storageDir: sd,
        userDataDir: userData,
      });
      await waitForEditorReady(again.window, { timeout: 30000 });
      await expect.poll(() => noteTitles(again.window, encInfo.sdId as string)).toContain(title);
      await again.app.close().catch(() => undefined);
    } finally {
      await relaunched.app.close().catch(() => undefined);
      await rm(sd, { recursive: true, force: true });
      await rm(userData, { recursive: true, force: true });
      await rm(replacement, { recursive: true, force: true });
    }
  });
});
