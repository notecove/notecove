/**
 * Issue scenarios for converting storage directories between plaintext and encrypted.
 *
 * 1. A new encrypted SD holds only ciphertext on disk, and decrypts to a different directory.
 * 2. A plaintext SD is encrypted to another location; a second profile attaches the copy and edits
 *    flow both ways.
 *
 * Every on-disk check reads raw bytes with the plaintext scanner, never through the app.
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import type { Locator } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { waitForContextMenu, waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanSdForPlaintext } from './utils/sd-plaintext-scanner';
import { ENCRYPTION_BETA_ACK_LABEL } from '@notecove/shared';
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

interface SdSummary {
  id: string;
  name: string;
  path: string;
  encrypted?: boolean;
}

async function listSds(page: Page): Promise<SdSummary[]> {
  return page.evaluate<SdSummary[]>(() => window.electronAPI.sd.list());
}

/** Monkey-patches the native folder picker (main process) to return `path` on its next call. */
async function stubFolderPicker(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(
    ({ dialog }, { p }) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] });
    },
    { p: path }
  );
}

/** Opens Settings, right-clicks the named SD's row, and picks Encrypt…/Decrypt… from its menu. */
async function openConvertDialogFor(
  window: Page,
  sdName: string,
  decrypting: boolean
): Promise<Locator> {
  const settingsButton = window.locator('button[title="Settings"]');
  await settingsButton.click();
  const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
  await expect(settingsDialog).toBeVisible();

  const sdItem = settingsDialog.locator('li', { hasText: sdName }).first();
  await sdItem.click({ button: 'right' });
  await waitForContextMenu(window);
  await window
    .locator('[role="menuitem"]', { hasText: decrypting ? 'Decrypt…' : 'Encrypt…' })
    .click();

  const convertDialog = window.locator('[role="dialog"]', {
    hasText: decrypting ? 'Decrypt storage space' : 'Encrypt storage space',
  });
  await expect(convertDialog).toBeVisible();
  return convertDialog;
}

/**
 * Drives ConvertStorageDialog, via the real UI, from the 'form' phase through to 'delete-offer'
 * (acknowledging the recovery-key step for an encrypt). The folder picker is stubbed to
 * `targetParent` for the "Choose location…" step.
 */
async function driveConvertToDeleteOffer(
  app: ElectronApplication,
  window: Page,
  sd: SdSummary,
  targetParent: string
): Promise<Locator> {
  const decrypting = sd.encrypted === true;
  await stubFolderPicker(app, targetParent);

  const convertDialog = await openConvertDialogFor(window, sd.name, decrypting);
  await convertDialog.locator('button', { hasText: 'Choose location…' }).click();

  if (!decrypting) {
    await convertDialog
      .locator('label', { hasText: ENCRYPTION_BETA_ACK_LABEL })
      .locator('input[type="checkbox"]')
      .check();
    await convertDialog.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
    await convertDialog.getByLabel('Confirm passphrase').fill(PASSPHRASE);
  }

  await convertDialog
    .getByRole('button', { name: decrypting ? 'Decrypt' : 'Encrypt', exact: true })
    .click();

  if (!decrypting) {
    await expect(convertDialog.locator('text=Save this recovery key')).toBeVisible({
      timeout: 30000,
    });
    await convertDialog
      .locator('label', { hasText: 'I have saved the recovery key' })
      .locator('input[type="checkbox"]')
      .check();
    await convertDialog.getByRole('button', { name: 'Done', exact: true }).click();
  }

  await expect(convertDialog.locator('text=is still on disk')).toBeVisible({ timeout: 30000 });
  return convertDialog;
}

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
    await expect.poll(() => noteTitles(page, newSdId), { timeout: 30000 }).toContain(title);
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

test.describe('ConvertStorageDialog: Delete Now / Not Now (driven via the real UI)', () => {
  let parent: string;

  test.beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'notecove-encconv-ui-'));
  });

  test.afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  test('encrypt via the dialog, then Not Now: old copy stays on disk and is offered later', async ({
    launchInstance,
  }) => {
    const name = uniqueName('enc-ui-notnow');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    const [plainSd] = await listSds(window);
    if (!plainSd) throw new Error('profile has no SD');

    const convertDialog = await driveConvertToDeleteOffer(app, window, plainSd, parent);
    await convertDialog.getByRole('button', { name: 'Not Now', exact: true }).click();
    await expect(convertDialog).toHaveCount(0);

    // The old, pre-encryption copy is untouched on disk. (The default e2e "Test Storage" SD is
    // created directly in the database by the test harness, bypassing the normal creation path,
    // so it never gets an on-disk SD_ID marker — check for its content directories instead.)
    expect(existsSync(plainSd.path)).toBe(true);
    expect(existsSync(join(plainSd.path, 'notes'))).toBe(true);

    // Close Settings and reopen it: the old copy shows up in the Pending Cleanup list.
    const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
    await window.keyboard.press('Escape');
    await expect(settingsDialog).toHaveCount(0);
    await window.locator('button[title="Settings"]').click();
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.locator('text=Pending Cleanup')).toBeVisible();
    // Match on the old SD's unique path, not its name: the newly-converted SD defaults to
    // "<name> (encrypted)", which also contains the old name as a substring.
    await expect(settingsDialog.locator('li', { hasText: plainSd.path })).toBeVisible();
  });

  test('encrypt via the dialog, then Delete Now: old copy is backed up and removed', async ({
    launchInstance,
  }) => {
    const name = uniqueName('enc-ui-delnow');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    const [plainSd] = await listSds(window);
    if (!plainSd) throw new Error('profile has no SD');

    const convertDialog = await driveConvertToDeleteOffer(app, window, plainSd, parent);

    const deleteNowButton = convertDialog.getByRole('button', { name: 'Delete Now', exact: true });
    await expect(deleteNowButton).toBeEnabled({ timeout: 60000 });

    const backupParent = mkdtempSync(join(tmpdir(), 'notecove-encconv-backup-'));
    await stubFolderPicker(app, backupParent);
    await deleteNowButton.click();
    await expect(convertDialog).toHaveCount(0, { timeout: 30000 });

    const backupDir = join(backupParent, `${basename(plainSd.path)}-backup-${plainSd.id}`);
    expect(existsSync(backupDir)).toBe(true);
    expect(existsSync(join(backupDir, 'notes'))).toBe(true);
    expect(readdirSync(backupDir).length).toBeGreaterThan(0);

    // The original is gone, and no pending-cleanup record remains for it. The Settings dialog
    // was never closed (ConvertStorageDialog was layered on top of it), so it reflects the
    // post-delete state directly.
    expect(existsSync(plainSd.path)).toBe(false);
    const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.locator('text=Pending Cleanup')).not.toBeVisible();

    rmSync(backupParent, { recursive: true, force: true });
  });

  test('decrypt via the dialog, then Not Now: old encrypted copy stays on disk and is offered later', async ({
    launchInstance,
  }) => {
    const name = uniqueName('dec-ui-notnow');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    const created = await createEncryptedSd(window, {
      name: 'Vault',
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const encSd: SdSummary = {
      id: created.sdId,
      name: 'Vault',
      path: join(parent, 'Vault'),
      encrypted: true,
    };

    const decryptParent = mkdtempSync(join(tmpdir(), 'notecove-decconv-ui-'));
    const convertDialog = await driveConvertToDeleteOffer(app, window, encSd, decryptParent);
    await convertDialog.getByRole('button', { name: 'Not Now', exact: true }).click();
    await expect(convertDialog).toHaveCount(0);

    // The old, pre-decryption encrypted copy is untouched on disk.
    expect(existsSync(encSd.path)).toBe(true);
    expect(existsSync(join(encSd.path, 'SD_ID'))).toBe(true);

    const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
    await window.keyboard.press('Escape');
    await expect(settingsDialog).toHaveCount(0);
    await window.locator('button[title="Settings"]').click();
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.locator('text=Pending Cleanup')).toBeVisible();
    // Match on the old SD's unique path, not its name: the newly-decrypted SD defaults to
    // "<name> (decrypted)", which also contains the old name as a substring.
    await expect(settingsDialog.locator('li', { hasText: encSd.path })).toBeVisible();

    rmSync(decryptParent, { recursive: true, force: true });
  });

  test('decrypt via the dialog, then Delete Now: old encrypted copy is backed up and removed', async ({
    launchInstance,
  }) => {
    const name = uniqueName('dec-ui-delnow');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    const created = await createEncryptedSd(window, {
      name: 'Vault',
      parentPath: parent,
      passphrase: PASSPHRASE,
    });
    const encSd: SdSummary = {
      id: created.sdId,
      name: 'Vault',
      path: join(parent, 'Vault'),
      encrypted: true,
    };

    const decryptParent = mkdtempSync(join(tmpdir(), 'notecove-decconv-ui-'));
    const convertDialog = await driveConvertToDeleteOffer(app, window, encSd, decryptParent);

    const deleteNowButton = convertDialog.getByRole('button', { name: 'Delete Now', exact: true });
    await expect(deleteNowButton).toBeEnabled({ timeout: 60000 });

    const backupParent = mkdtempSync(join(tmpdir(), 'notecove-decconv-backup-'));
    await stubFolderPicker(app, backupParent);
    await deleteNowButton.click();
    await expect(convertDialog).toHaveCount(0, { timeout: 30000 });

    const backupDir = join(backupParent, `${basename(encSd.path)}-backup-${encSd.id}`);
    expect(existsSync(backupDir)).toBe(true);
    expect(existsSync(join(backupDir, 'SD_ID'))).toBe(true);
    expect(readdirSync(backupDir).length).toBeGreaterThan(0);

    expect(existsSync(encSd.path)).toBe(false);
    const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.locator('text=Pending Cleanup')).not.toBeVisible();

    rmSync(decryptParent, { recursive: true, force: true });
    rmSync(backupParent, { recursive: true, force: true });
  });
});

test.describe('Pending Cleanup list: come-back-later delete', () => {
  let parent: string;

  test.beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'notecove-pendingcleanup-'));
  });

  test.afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  test('declining at conversion time, closing the dialog, and deleting later from the list', async ({
    launchInstance,
  }) => {
    const name = uniqueName('pending-cleanup');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    const [plainSd] = await listSds(window);
    if (!plainSd) throw new Error('profile has no SD');

    const convertDialog = await driveConvertToDeleteOffer(app, window, plainSd, parent);
    await convertDialog.getByRole('button', { name: 'Not Now', exact: true }).click();
    await expect(convertDialog).toHaveCount(0);

    // Close Settings entirely, then come back later. Match on the old SD's unique path, not its
    // name: the newly-converted SD defaults to "<name> (encrypted)", which also contains the old
    // name as a substring, so matching by name alone would be ambiguous.
    const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
    await expect(settingsDialog.locator('li', { hasText: plainSd.path })).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(settingsDialog).toHaveCount(0);

    const settingsButton = window.locator('button[title="Settings"]');
    await settingsButton.click();
    await expect(settingsDialog).toBeVisible();
    const row = settingsDialog.locator('li', { hasText: plainSd.path });
    await expect(row).toBeVisible();

    const deleteNowButton = row.getByRole('button', { name: 'Delete Now', exact: true });
    await expect(deleteNowButton).toBeEnabled({ timeout: 60000 });

    const backupParent = mkdtempSync(join(tmpdir(), 'notecove-pendingcleanup-backup-'));
    await stubFolderPicker(app, backupParent);
    await deleteNowButton.click();
    await expect(row).toHaveCount(0, { timeout: 30000 });
    await expect(settingsDialog.locator('text=Pending Cleanup')).not.toBeVisible();

    const backupDir = join(backupParent, `${basename(plainSd.path)}-backup-${plainSd.id}`);
    expect(existsSync(backupDir)).toBe(true);
    expect(existsSync(join(backupDir, 'notes'))).toBe(true);
    expect(existsSync(plainSd.path)).toBe(false);

    rmSync(backupParent, { recursive: true, force: true });
  });
});

/**
 * Builds an orphan SD directory on disk (GH #59's retroactive cleanup path): a folder with an
 * SD_ID marker and (optionally) a MIGRATED_TO marker pointing at some target SD. `targetSdId`
 * defaults to an id that isn't registered in this profile, so the dialog's "not registered"
 * info notice applies rather than the catch-up gate.
 */
function makeOrphanSdDir(
  parent: string,
  dirName: string,
  sdId: string,
  options: { migrated?: boolean; targetSdId?: string; direction?: 'encrypt' | 'decrypt' } = {}
): string {
  const {
    migrated = true,
    targetSdId = `unregistered-target-${sdId}`,
    direction = 'encrypt',
  } = options;
  const sdPath = join(parent, dirName);
  mkdirSync(join(sdPath, 'notes'), { recursive: true });
  writeFileSync(join(sdPath, 'SD_ID'), sdId);
  writeFileSync(join(sdPath, 'notes', 'leftover.txt'), 'leftover content from before conversion');
  if (migrated) {
    writeFileSync(
      join(sdPath, 'MIGRATED_TO'),
      JSON.stringify({ version: 1, targetSdId, direction, at: Date.now() })
    );
  }
  return sdPath;
}

/** Opens Settings and clicks the entry point for OrphanSdCleanupDialog. */
async function openOrphanCleanupDialog(window: Page): Promise<{
  settingsDialog: Locator;
  orphanDialog: Locator;
}> {
  const settingsButton = window.locator('button[title="Settings"]');
  await settingsButton.click();
  const settingsDialog = window.locator('[role="dialog"]', { hasText: 'Settings' });
  await expect(settingsDialog).toBeVisible();

  await settingsDialog
    .locator('button', { hasText: 'Clean up an old unencrypted storage directory' })
    .click();

  const orphanDialog = window.locator('[role="dialog"]', {
    hasText: 'Clean Up Old Storage Directory',
  });
  await expect(orphanDialog).toBeVisible();
  return { settingsDialog, orphanDialog };
}

test.describe('OrphanSdCleanupDialog: retroactive cleanup of a pre-existing orphan (GH #59)', () => {
  let parent: string;

  test.beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'notecove-orphan-cleanup-'));
  });

  test.afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  test('verifies, warns, backs up, and deletes an orphan SD found via the native picker', async ({
    launchInstance,
  }) => {
    const name = uniqueName('orphan-happy');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    const orphanSdId = `orphan-${Date.now().toString(36)}`;
    const orphanPath = makeOrphanSdDir(parent, 'OldPlain', orphanSdId);

    // The dialog's native picker fires immediately when it opens (looking for the orphan folder
    // itself), so this must be stubbed before clicking the entry point, not after.
    await stubFolderPicker(app, orphanPath);

    const { orphanDialog } = await openOrphanCleanupDialog(window);

    await expect(orphanDialog.locator('text=pre-encryption copy of a storage space')).toBeVisible({
      timeout: 15000,
    });
    await expect(orphanDialog.locator("text=isn't registered in this profile")).toBeVisible();

    const deleteButton = orphanDialog.getByRole('button', {
      name: 'Delete Old Copy…',
      exact: true,
    });
    await expect(deleteButton).toBeEnabled();

    // Re-stub the picker for the second, different native-picker call: the backup destination.
    const backupParent = mkdtempSync(join(tmpdir(), 'notecove-orphan-backup-'));
    await stubFolderPicker(app, backupParent);
    await deleteButton.click();

    await expect(orphanDialog.locator('text=has been backed up and removed')).toBeVisible({
      timeout: 30000,
    });

    const backupDir = join(backupParent, `${basename(orphanPath)}-backup-${orphanSdId}`);
    expect(existsSync(backupDir)).toBe(true);
    expect(existsSync(join(backupDir, 'notes', 'leftover.txt'))).toBe(true);
    expect(readdirSync(backupDir).length).toBeGreaterThan(0);
    // The original orphan directory is gone.
    expect(existsSync(orphanPath)).toBe(false);

    await orphanDialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(orphanDialog).toHaveCount(0);

    rmSync(backupParent, { recursive: true, force: true });
  });

  test('rejects a non-orphan folder (no MIGRATED_TO marker) with a clear error, not a crash', async ({
    launchInstance,
  }) => {
    const name = uniqueName('orphan-reject');
    const { app, window } = await launchInstance({ name });
    await waitForEditorReady(window, { timeout: 20000 });

    // Has an SD_ID but was never converted, so it isn't an orphan left behind by GH #59's
    // encrypt/decrypt flow.
    const notOrphanPath = makeOrphanSdDir(parent, 'NeverConverted', 'never-converted-sd', {
      migrated: false,
    });

    await stubFolderPicker(app, notOrphanPath);

    const { orphanDialog } = await openOrphanCleanupDialog(window);

    await expect(
      orphanDialog.locator('text=was not left behind by an encryption/decryption conversion')
    ).toBeVisible({ timeout: 15000 });

    // The dialog surfaces the error and stays usable -- no crash -- and never touches the folder.
    await expect(orphanDialog.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
    expect(existsSync(notOrphanPath)).toBe(true);
    expect(existsSync(join(notOrphanPath, 'SD_ID'))).toBe(true);

    await orphanDialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(orphanDialog).toHaveCount(0);
  });
});
