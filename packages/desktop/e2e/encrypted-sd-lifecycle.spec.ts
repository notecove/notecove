/**
 * Issue scenarios for the life of an encrypted storage directory on a profile:
 *
 * 3. A profile attaches an encrypted SD in password mode, is prompted to unlock, then decrypts it.
 * 4. A note moves from an encrypted SD to a plaintext one and back, checked from another profile.
 * 5. Password vs passwordless unlock, manual lock/unlock, and auto-lock after idle time.
 * 7. A second instance on an SD that was encrypted elsewhere sees it frozen, with a banner.
 *
 * On-disk claims are checked with the plaintext scanner, never through the app.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ENCRYPTION_BETA_ACK_LABEL } from '@notecove/shared';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import {
  attachEncryptedSd,
  createEncryptedSd,
  createNoteWithContent,
  expectNoPlaintextOnDisk,
  getLockState,
  inspectSdPath,
  listNotes,
  type NoteRow,
  noteTitles,
} from './utils/encrypted-sd-helpers';

const PASSPHRASE = 'e2e lifecycle passphrase';
const LOCAL_PASSWORD = 'e2e local password';

const uniqueName = (base: string): string => `${base}-${Date.now().toString(36)}`;
const secretTitle = (label: string): string => `Zq${label}${Date.now().toString(36)}Xv`;

test.describe('encrypted SD lifecycle', () => {
  let parent: string;

  test.beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'notecove-enclife-'));
  });

  test.afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  test('password-mode attach is prompted to unlock, then decrypts', async ({ launchInstance }) => {
    const name1 = uniqueName('enc-life-a');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-life-b');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    const created = await createEncryptedSd(inst1.window, {
      name: 'Vault',
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const title = secretTitle('L');
    await createNoteWithContent(name1, created.sdId, title, 'attach then decrypt');

    // Attach on the second profile asking for a password at startup
    const attached = await inst2.window.evaluate(
      (o) =>
        window.electronAPI.sd.attachEncrypted({
          name: 'Vault',
          path: o.path,
          secret: { passphrase: o.passphrase },
          mode: 'password',
          localPassword: o.localPassword,
        }),
      { path: join(parent, 'Vault'), passphrase: PASSPHRASE, localPassword: LOCAL_PASSWORD }
    );
    expect(attached).toMatchObject({ status: 'attached', mode: 'password' });

    // Locking shows the banner with an Unlock action
    expect(
      await inst2.window.evaluate((id) => window.electronAPI.sd.lock(id), created.sdId)
    ).toEqual({ status: 'locked' });
    await expect(inst2.window.getByText('“Vault” is encrypted and locked.')).toBeVisible();
    await expect(inst2.window.getByRole('button', { name: 'Unlock…' })).toBeVisible();

    // Unlock through the dialog: a wrong password is refused, the right one unlocks
    await inst2.window.getByRole('button', { name: 'Unlock…' }).click();
    const unlock = inst2.window.getByRole('dialog', { name: /Unlock/ });
    await unlock.getByLabel('Local password').fill('nope');
    await unlock.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(unlock.getByText('That is incorrect. Try again.')).toBeVisible();
    await unlock.getByLabel('Local password').fill(LOCAL_PASSWORD);
    await unlock.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(inst2.window.getByText('“Vault” is encrypted and locked.')).toBeHidden();
    expect(await getLockState(inst2.window, created.sdId)).toBe('unlocked');
    await expect.poll(() => noteTitles(inst2.window, created.sdId)).toContain(title);

    // Decrypt to a different directory; the copy comes up with the note
    const plainPath = join(parent, 'Plain');
    const { newSdId } = await inst2.window.evaluate((o) => window.electronAPI.sd.decrypt(o), {
      sdId: created.sdId,
      targetPath: plainPath,
      name: 'Plain',
    });
    expect((await inspectSdPath(inst2.window, plainPath)).encrypted).toBe(false);
    await expect.poll(() => noteTitles(inst2.window, newSdId)).toContain(title);
  });

  test('note moves encrypted → plaintext → encrypted, verified from another profile', async ({
    launchInstance,
  }) => {
    const name1 = uniqueName('enc-move-a');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-move-b');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    // The move to a plaintext SD asks for confirmation in a native dialog; answer it and count asks
    const answerMoveDialog = (response: 0 | 1): Promise<void> =>
      inst1.app.evaluate(({ dialog }, r) => {
        const g = globalThis as unknown as { moveAsks: number };
        g.moveAsks = 0;
        dialog.showMessageBox = () => {
          g.moveAsks++;
          return Promise.resolve({ response: r, checkboxChecked: false });
        };
      }, response);
    const moveAsks = (): Promise<number> =>
      inst1.app.evaluate(() => (globalThis as unknown as { moveAsks: number }).moveAsks);
    await answerMoveDialog(0);

    const vault = await createEncryptedSd(inst1.window, {
      name: 'Vault',
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const openId = await inst1.window.evaluate(
      (p) => window.electronAPI.sd.createNew('Open', p),
      parent
    );
    const vaultPath = join(parent, 'Vault');
    const openPath = join(parent, 'Open');

    expect(
      await attachEncryptedSd(inst2.window, {
        name: 'Vault',
        path: vaultPath,
        passphrase: PASSPHRASE,
      })
    ).toEqual({ status: 'attached', sdId: vault.sdId });
    await inst2.window.evaluate((o) => window.electronAPI.sd.create(o.name, o.path), {
      name: 'Open',
      path: openPath,
    });

    const title = secretTitle('M');
    const noteId = await createNoteWithContent(name1, vault.sdId, title, 'moving house');
    const liveNote = async (
      target: typeof inst1.window,
      sdId: string
    ): Promise<NoteRow | undefined> =>
      (await listNotes(target, sdId)).find((n) => n.title === title && !n.deleted);

    // Declining the confirmation keeps the note where it was
    await expect(
      inst1.window.evaluate((o) => window.electronAPI.note.move(o.id, null, o.sd), {
        id: noteId,
        sd: openId,
      })
    ).rejects.toThrow();
    expect(await moveAsks()).toBe(1);
    expect(await liveNote(inst1.window, vault.sdId)).toBeTruthy();
    expect(await liveNote(inst1.window, openId)).toBeUndefined();
    await answerMoveDialog(1);

    // Encrypted → plaintext
    await inst1.window.evaluate((o) => window.electronAPI.note.move(o.id, null, o.sd), {
      id: noteId,
      sd: openId,
    });
    await expect.poll(() => liveNote(inst2.window, openId), { timeout: 30000 }).toBeTruthy();
    await expect.poll(() => liveNote(inst2.window, vault.sdId), { timeout: 30000 }).toBeUndefined();
    expect(await moveAsks()).toBe(1);
    // Whatever is in the encrypted SD is still only ciphertext
    await expectNoPlaintextOnDisk([vaultPath], [title, 'moving house']);

    // Plaintext → encrypted
    const inOpen = await liveNote(inst1.window, openId);
    if (!inOpen) throw new Error('moved note not found in the plaintext SD');
    await inst1.window.evaluate((o) => window.electronAPI.note.move(o.id, null, o.sd), {
      id: inOpen.id,
      sd: vault.sdId,
    });
    await expect.poll(() => liveNote(inst2.window, vault.sdId), { timeout: 30000 }).toBeTruthy();
    await expect.poll(() => liveNote(inst2.window, openId), { timeout: 30000 }).toBeUndefined();
    await expectNoPlaintextOnDisk([vaultPath], [title, 'moving house']);
  });

  test('unlock modes, manual lock, and auto-lock after idle', async ({ launchInstance }) => {
    const name = uniqueName('enc-modes');
    const { app, window: page } = await launchInstance({ name });
    await waitForEditorReady(page, { timeout: 20000 });

    const created = await createEncryptedSd(page, {
      name: 'Vault',
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const sdId = created.sdId;

    // Passwordless (default): not lockable, never prompts
    expect(await getLockState(page, sdId)).toBe('unlocked');
    expect(await page.evaluate((id) => window.electronAPI.sd.lock(id), sdId)).toEqual({
      status: 'not-lockable',
    });
    expect(
      (await page.evaluate((id) => window.electronAPI.sd.encryption.details(id), sdId)).mode
    ).toBe('passwordless');

    // Switching to password mode needs a local password
    expect(
      await page.evaluate(
        (id) => window.electronAPI.sd.encryption.setUnlockMode(id, 'password'),
        sdId
      )
    ).toMatchObject({ status: 'local-password-required' });
    expect(
      await page.evaluate(
        (o) => window.electronAPI.sd.encryption.setUnlockMode(o.id, 'password', o.pw),
        { id: sdId, pw: LOCAL_PASSWORD }
      )
    ).toMatchObject({ status: 'changed', mode: 'password' });

    // Manual lock / unlock
    expect(await page.evaluate((id) => window.electronAPI.sd.lock(id), sdId)).toEqual({
      status: 'locked',
    });
    expect(await getLockState(page, sdId)).toBe('locked');
    expect(
      await page.evaluate((o) => window.electronAPI.sd.unlock(o.id, { localPassword: o.pw }), {
        id: sdId,
        pw: LOCAL_PASSWORD,
      })
    ).toEqual({ status: 'unlocked', mode: 'password' });

    // Auto-lock: 1 minute setting, the machine reports an hour of idle time; the check runs every 30s
    await app.evaluate(({ powerMonitor }) => {
      powerMonitor.getSystemIdleTime = () => 3600;
    });
    await page.evaluate(() => window.electronAPI.appState.set('autoLockMinutes', '1'));
    await expect.poll(() => getLockState(page, sdId), { timeout: 60000 }).toBe('locked');

    // Back to passwordless: unlock, switch mode, and it is no longer lockable
    await page.evaluate((o) => window.electronAPI.sd.unlock(o.id, { localPassword: o.pw }), {
      id: sdId,
      pw: LOCAL_PASSWORD,
    });
    expect(
      await page.evaluate(
        (id) => window.electronAPI.sd.encryption.setUnlockMode(id, 'passwordless'),
        sdId
      )
    ).toMatchObject({ status: 'changed', mode: 'passwordless' });
    expect(await page.evaluate((id) => window.electronAPI.sd.lock(id), sdId)).toEqual({
      status: 'not-lockable',
    });
  });

  test('enabling encryption warns about beta and the local database, and needs the recovery key saved', async ({
    launchInstance,
  }) => {
    const { window: page } = await launchInstance({ name: uniqueName('enc-warn') });
    await waitForEditorReady(page, { timeout: 20000 });

    await page.locator('button[title="Settings"]').click();
    const settings = page.locator('[role="dialog"]', { hasText: 'Settings' });
    await settings.getByRole('button', { name: 'Add Space' }).click();
    const add = page.locator('[role="dialog"]', { hasText: 'Add Storage Space' });

    // No warning until encryption is switched on
    await expect(add.getByRole('note')).toHaveCount(0);
    await add.getByLabel('Encrypt this storage space').check();
    await expect(add.getByRole('note').filter({ hasText: 'local database' })).toContainText(
      'not encrypted'
    );
    await expect(add.getByRole('note').filter({ hasText: 'in beta' })).toBeVisible();

    await add.getByLabel('Name').fill('Warned');
    await add.getByLabel('Location').fill(parent);
    await add.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
    await add.getByLabel('Confirm passphrase').fill(PASSPHRASE);

    // Add stays disabled until the beta warning is acknowledged
    const addButton = add.getByRole('button', { name: 'Add', exact: true });
    await expect(addButton).toBeDisabled();
    await add.getByLabel(ENCRYPTION_BETA_ACK_LABEL).check();
    await expect(addButton).toBeEnabled();
    await addButton.click();

    // The recovery key is shown, and the dialog cannot be dismissed until it is acknowledged
    const done = add.getByRole('button', { name: 'Done' });
    await expect(add.getByLabel('Copy recovery key')).toBeVisible();
    await expect(done).toBeDisabled();
    await add.getByLabel('I have saved the recovery key').check();
    await expect(done).toBeEnabled();
    await done.click();
    await expect(add).toBeHidden();

    const state = await inspectSdPath(page, join(parent, 'Warned'));
    expect(state).toMatchObject({ isSd: true, encrypted: true });
    await expectNoPlaintextOnDisk([join(parent, 'Warned')], []);
  });

  test('second instance on an SD encrypted elsewhere sees it frozen with a banner', async ({
    launchInstance,
  }) => {
    const name1 = uniqueName('enc-mig-a');
    const inst1 = await launchInstance({ name: name1 });
    const name2 = uniqueName('enc-mig-b');
    const inst2 = await launchInstance({ name: name2 });
    await waitForEditorReady(inst1.window, { timeout: 20000 });
    await waitForEditorReady(inst2.window, { timeout: 20000 });

    // Both profiles share one plaintext SD
    const sdId1 = await inst1.window.evaluate(
      (p) => window.electronAPI.sd.createNew('Shared', p),
      parent
    );
    const sharedPath = join(parent, 'Shared');
    await inst2.window.evaluate((o) => window.electronAPI.sd.create(o.name, o.path), {
      name: 'Shared',
      path: sharedPath,
    });
    expect(await inst2.window.evaluate(() => window.electronAPI.sd.getMigratedSds())).toEqual([]);

    // Instance one encrypts it into a new location
    const { newSdId } = await inst1.window.evaluate((o) => window.electronAPI.sd.encrypt(o), {
      sdId: sdId1,
      targetPath: join(parent, 'Sealed'),
      name: 'Sealed',
      passphrase: PASSPHRASE,
    });

    // The old directory is frozen; the second instance shows the banner pointing at the new copy
    await expect
      .poll(() => inst2.window.evaluate(() => window.electronAPI.sd.getMigratedSds()), {
        timeout: 60000,
      })
      .toEqual([
        expect.objectContaining({ name: 'Shared', targetSdId: newSdId, direction: 'encrypt' }),
      ]);
    await expect(inst2.window.getByRole('button', { name: 'Unfreeze…' })).toBeVisible();
  });
});
