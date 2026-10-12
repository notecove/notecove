/**
 * Issue scenarios for converting storage directories between plaintext and encrypted.
 *
 * 1. A new encrypted SD holds only ciphertext on disk, and decrypts to a different directory.
 * 2. A plaintext SD is encrypted to another location; a second profile attaches the copy and edits
 *    flow both ways.
 *
 * Every on-disk check reads raw bytes with the plaintext scanner, never through the app.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanSdForPlaintext } from './utils/sd-plaintext-scanner';
import {
  attachEncryptedSd,
  createEncryptedSd,
  createNoteWithContent,
  expectNoPlaintextOnDisk,
  getLockState,
  inspectSdPath,
  noteTitles,
} from './utils/encrypted-sd-helpers';

const PASSPHRASE = 'e2e conversion passphrase';

const uniqueName = (base: string): string => `${base}-${Date.now().toString(36)}`;
const secretTitle = (label: string): string => `Zq${label}${Date.now().toString(36)}Xv`;

test.describe('encrypted SD conversion', () => {
  let parent: string;

  test.beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'notecove-encconv-'));
  });

  test.afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  test('new encrypted SD is ciphertext on disk and decrypts to a different directory', async ({
    launchInstance,
  }) => {
    const name = uniqueName('enc-decrypt');
    const { window: page } = await launchInstance({ name });
    await waitForEditorReady(page, { timeout: 20000 });

    const created = await createEncryptedSd(page, {
      name: 'Vault',
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const vaultPath = join(parent, 'Vault');
    const title = secretTitle('D');
    await createNoteWithContent(name, created.sdId, title, 'decrypt me please');

    await expectNoPlaintextOnDisk([vaultPath], [title, 'decrypt me please']);

    const plainPath = join(parent, 'Plain');
    const { newSdId } = await page.evaluate((o) => window.electronAPI.sd.decrypt(o), {
      sdId: created.sdId,
      targetPath: plainPath,
      name: 'Plain',
    });
    expect(newSdId).not.toBe(created.sdId);

    // The copy is a plain SD that holds the note; the encrypted original is untouched on disk
    expect((await inspectSdPath(page, plainPath)).encrypted).toBe(false);
    await expect.poll(() => noteTitles(page, newSdId)).toContain(title);
    const original = await scanSdForPlaintext(vaultPath);
    expect(original.violations).toEqual([]);
  });

  test('plaintext SD is encrypted to another location; a second profile sees edits both ways', async ({
    launchInstance,
  }) => {
    const name1 = uniqueName('enc-conv-1');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-conv-2');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const sds = (await inst1.window.evaluate(() => window.electronAPI.sd.list())) as {
      id: string;
    }[];
    const plainSd = sds[0];
    if (!plainSd) throw new Error('profile has no SD');

    const before = secretTitle('P');
    await createNoteWithContent(name1, plainSd.id, before, 'written before encryption');

    const encPath = join(parent, 'Sealed');
    const { newSdId, recoveryKey } = await inst1.window.evaluate(
      (o) => window.electronAPI.sd.encrypt(o),
      { sdId: plainSd.id, targetPath: encPath, name: 'Sealed', passphrase: PASSPHRASE }
    );
    expect(recoveryKey.length).toBeGreaterThan(0);
    await expectNoPlaintextOnDisk([encPath], [before, 'written before encryption']);

    const attached = await attachEncryptedSd(inst2.window, {
      name: 'Sealed',
      path: encPath,
      passphrase: PASSPHRASE,
    });
    expect(attached).toEqual({ status: 'attached', sdId: newSdId });
    expect(await getLockState(inst2.window, newSdId)).toBe('unlocked');
    await expect.poll(() => noteTitles(inst2.window, newSdId)).toContain(before);

    const fromOne = secretTitle('A');
    const fromTwo = secretTitle('B');
    await createNoteWithContent(name1, newSdId, fromOne, 'from the first profile');
    await createNoteWithContent(name2, newSdId, fromTwo, 'from the second profile');
    await expect
      .poll(() => noteTitles(inst2.window, newSdId), { timeout: 30000 })
      .toContain(fromOne);
    await expect
      .poll(() => noteTitles(inst1.window, newSdId), { timeout: 30000 })
      .toContain(fromTwo);

    await expectNoPlaintextOnDisk([encPath], [fromOne, fromTwo, 'from the first profile']);
  });

  test('projects survive encrypting a plaintext SD', async ({ launchInstance }) => {
    const name = uniqueName('enc-projects');
    const { window: page } = await launchInstance({ name });
    await waitForEditorReady(page, { timeout: 20000 });

    const sds = (await page.evaluate(() => window.electronAPI.sd.list())) as { id: string }[];
    const plainSd = sds[0];
    if (!plainSd) throw new Error('profile has no SD');

    await page.evaluate((o) => window.electronAPI.project.create(o), {
      sdId: plainSd.id,
      name: 'Keep Me',
      slugPrefix: 'KEEP',
    });

    const { newSdId } = await page.evaluate((o) => window.electronAPI.sd.encrypt(o), {
      sdId: plainSd.id,
      targetPath: join(parent, 'SealedProjects'),
      name: 'SealedProjects',
      passphrase: PASSPHRASE,
    });

    await expect
      .poll(
        async () => {
          const projects = (await page.evaluate(
            (id) => window.electronAPI.project.listBySd(id, false),
            newSdId
          )) as { slugPrefix: string }[];
          return projects.map((p) => p.slugPrefix);
        },
        { timeout: 15000 }
      )
      .toContain('KEEP');
  });
});
