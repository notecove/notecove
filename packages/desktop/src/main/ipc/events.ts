/**
 * IPC Event Emitter
 *
 * Sends events from main process to renderer processes.
 */

import type { SyncProgress } from './types';
import { safeBroadcast } from '../safe-broadcast';

export class IPCEvents {
  static sendNoteUpdated(noteId: string, update: Uint8Array): void {
    safeBroadcast('note.modified', noteId, update);
  }

  static sendNoteDeleted(noteId: string): void {
    safeBroadcast('note.deleted', noteId);
  }

  static sendFolderUpdated(folderId: string): void {
    safeBroadcast('folder.updated', folderId);
  }

  static sendSyncProgress(sdId: string, progress: SyncProgress): void {
    safeBroadcast('sync:progress', sdId, progress);
  }
}
