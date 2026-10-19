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
