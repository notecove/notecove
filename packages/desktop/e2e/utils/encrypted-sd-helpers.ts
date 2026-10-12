/**
 * Helpers for e2e specs that drive encrypted storage directories through the app's real IPC
 * surface (sd.createEncrypted / sd.attachEncrypted / sd.getLockStates), plus the on-disk checks
 * shared by those specs.
 */

import { expect, type Page } from '../fixtures';
import { scanSdForPlaintext } from './sd-plaintext-scanner';
import { cliRequest, getTestSocketPath } from '../cross-machine-sync-helpers';

export type AttachResult =
  | { status: 'attached'; sdId: string }
  | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' };

export async function createEncryptedSd(
  page: Page,
  options: { name: string; parentPath: string; passphrase: string }
): Promise<{ sdId: string; recoveryKey: string }> {
  return page.evaluate((o) => window.electronAPI.sd.createEncrypted(o), options);
}

export async function attachEncryptedSd(
  page: Page,
  options: { name: string; path: string; passphrase: string }
): Promise<AttachResult> {
  return page.evaluate(async (o) => {
    const r = await window.electronAPI.sd.attachEncrypted({
      name: o.name,
      path: o.path,
      secret: { passphrase: o.passphrase },
    });
    return r.status === 'attached' ? { status: 'attached' as const, sdId: r.sdId } : r;
  }, options);
}

export async function inspectSdPath(
  page: Page,
  path: string
): Promise<{ isSd: boolean; encrypted: boolean; sdId: string | null; keysPresent: boolean }> {
  return page.evaluate((p) => window.electronAPI.sd.inspectPath(p), path);
}

export async function getLockState(page: Page, sdId: string): Promise<'locked' | 'unlocked'> {
  const states = await page.evaluate(() => window.electronAPI.sd.getLockStates());
  const state = states.find((s) => s.sdId === sdId);
  if (!state) throw new Error(`No lock state for SD ${sdId}`);
  return state.locked ? 'locked' : 'unlocked';
}

export interface NoteRow {
  id: string;
  title: string;
  deleted: boolean;
}

/** All notes of an SD, including deleted ones */
export async function listNotes(page: Page, sdId: string): Promise<NoteRow[]> {
  return (await page.evaluate((id) => window.electronAPI.note.list(id), sdId)) as NoteRow[];
}

/** Titles of the notes in an SD (including deleted ones) */
export async function noteTitles(page: Page, sdId: string): Promise<string[]> {
  const notes = await listNotes(page, sdId);
  return notes.map((n) => n.title);
}

/**
 * Attach, retrying while the sync link is still delivering the SD's files. A torn or empty marker
 * file mid-sync reads as not-synced or as "not a storage directory"; both heal on the next write.
 */
export async function attachEncryptedSdWhenSynced(
  page: Page,
  options: { name: string; path: string; passphrase: string },
  timeout = 60000
): Promise<string> {
  let sdId = '';
  await expect(async () => {
    try {
      const result = await attachEncryptedSd(page, options);
      expect(result.status).toBe('attached');
      if (result.status === 'attached') sdId = result.sdId;
    } catch (err) {
      if (!String(err).includes('not a NoteCove storage directory')) throw err;
      throw new Error('SD marker files still syncing', { cause: err });
    }
  }).toPass({ timeout });
  return sdId;
}

/**
 * Fails if any of the given encrypted storage directories holds plaintext outside the allowlist,
 * or any of the given strings in a readable name or file. Retried until `timeout`, since a sloppy
 * sync link may still be delivering files. Files that have only partly arrived are tolerated,
 * unless `requireComplete` is set: use that when nothing can still be in flight.
 */
export async function expectNoPlaintextOnDisk(
  sdPaths: string[],
  knownPlaintext: string[],
  options: { timeout?: number; requireComplete?: boolean } = {}
): Promise<void> {
  await expect(async () => {
    for (const sdPath of sdPaths) {
      const result = await scanSdForPlaintext(sdPath, { knownPlaintext });
      expect(result.violations, `plaintext in ${sdPath}`).toEqual([]);
      if (options.requireComplete === true) {
        expect(result.tornTails, `incomplete files in ${sdPath}`).toEqual([]);
      }
    }
  }).toPass({ timeout: options.timeout ?? 30000 });
}

/**
 * Create a note with markdown content through the instance's CLI server (the IPC `note.create`
 * ignores initial content). The first heading becomes the title.
 */
export async function createNoteWithContent(
  instanceName: string,
  sdId: string,
  title: string,
  body: string
): Promise<string> {
  const result = await cliRequest(getTestSocketPath(instanceName), 'POST', '/cli/notes', {
    sdId,
    content: `# ${title}\n\n${body}`,
  });
  if (result.statusCode !== 200) {
    throw new Error(`CLI note create failed: ${result.statusCode} ${JSON.stringify(result.body)}`);
  }
  return (result.body as { id: string }).id;
}
