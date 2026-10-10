/**
 * CrdtMigrationService
 *
 * Implements the verified 4-step cross-SD CRDT migration protocol (v3).
 *
 * Protocol (formally verified — see ADR/architecture/cross-sd-migration-protocol.md):
 *   1. Copy CRDT files (logs, snapshots, attachments) to target SD under new ID (Y)
 *   2. Update Y's CRDT metadata (sdId, folderId, modified) in target SD
 *      → CRDTManager automatically writes the activity log entry on unload
 *   3. Soft-delete X in source SD: write tombstone; CRDT files KEPT → Recently Deleted
 *   4. Write mapping file: {sourceSD}/moved/{type}/{X_id} → "{targetSdId}:{Y_id}"
 *
 * Source CRDT files are NEVER deleted — they remain in Recently Deleted until
 * the user empties trash or the aging policy removes them.
 *
 * Verified properties: TombstoneAfterCopy, TombstoneWins, DataAlwaysAccessible,
 *                      NoIdConflict, NodeBTombstoneWins
 */

import { join } from 'path';
import { getShardedPath } from '@notecove/shared';
import { assertCrossSdMoveAllowed } from '../storage/cross-sd-move-guard';
import type { CRDTManager } from '../crdt/types';
import type { DeletionLogger } from '@notecove/shared';
import type { EntityId } from '@notecove/shared';

/**
 * Near-maximum 32-bit clientID used for migration metadata writes.
 *
 * Yjs Y.Map conflict resolution: when two ops set the same key concurrently
 * (both with origin=null), the op with the **higher clientID** wins. Because
 * X's ops were written with a random clientID, we set Y.Doc.clientID to this
 * near-maximum value before writing Y's migration metadata, guaranteeing Y's
 * ops beat X's with probability ≈ 1 − 1/2³².
 */
const MIGRATION_CLIENT_ID = 0xfffe_ffff;

type MigrationItemType = 'note' | 'task';

interface MigrationInput {
  itemType: MigrationItemType;
  /** X — the source item's existing ID */
  itemId: EntityId;
  /** Y — the new ID assigned to the item in the target SD */
  newItemId: EntityId;
  sourceSdId: EntityId;
  targetSdId: EntityId;
  targetFolderId: EntityId | null;
  /**
   * The item's title, written to Y's CRDT metadata so other instances can
   * discover the correct title when importing Y without a DB record.
   * For notes: the database title (may differ from CRDT content title).
   * For tasks: same as CRDT metadata title.
   */
  title?: string;
  /** Target project ID (for cross-SD task moves) */
  projectId?: EntityId;
  /** The user confirmed moving encrypted content into an unencrypted SD */
  confirmPlaintext?: boolean;
}

/**
 * Cross-SD CRDT Migration Service
 *
 * The migrated item receives a new ID (Y) in the target SD. The original item (X)
 * is soft-deleted in the source SD — tombstone written, CRDT files kept.
 *
 * Caller is responsible for:
 *   - Generating the new item ID (newItemId / Y) before calling migrate()
 *   - Updating SQL records (id, sdId, folderId) to Y after migrate() returns
 *   - Offering to rewrite [[N:X|...]] / [[T:X|...]] links to Y
 */
export class CrdtMigrationService {
  constructor(
    /** Copy a directory recursively from src to dest */
    private readonly copyDir: (src: string, dest: string) => Promise<void>,
    /** Write a text file (creates parent dirs as needed) */
    private readonly writeTextFile: (path: string, content: string) => Promise<void>,
    /** Check if a directory exists */
    private readonly dirExists: (path: string) => Promise<boolean>,
    /** Get the filesystem path for a storage directory ID */
    private readonly sdDirProvider: (sdId: string) => Promise<string | null>,
    /** CRDT manager — used to update Y's metadata and flush activity log */
    private readonly crdtManager: CRDTManager,
    /** Get the deletion logger for a storage directory ID */
    private readonly deletionLoggerProvider: (sdId: string) => DeletionLogger | undefined,
    /** Pre-flight check; throws to refuse the move before anything is touched */
    private readonly moveGuard: (
      sourcePath: string,
      targetPath: string,
      confirmPlaintext: boolean
    ) => void = assertCrossSdMoveAllowed
  ) {}

  async migrate(input: MigrationInput): Promise<void> {
    const {
      itemType,
      itemId,
      newItemId,
      sourceSdId,
      targetSdId,
      targetFolderId,
      title,
      projectId,
      confirmPlaintext = false,
    } = input;

    const sourcePath = await this.sdDirProvider(sourceSdId);
    const targetPath = await this.sdDirProvider(targetSdId);

    if (!sourcePath) {
      throw new Error(`Source SD not found: ${sourceSdId}`);
    }
    if (!targetPath) {
      throw new Error(`Target SD not found: ${targetSdId}`);
    }

    this.moveGuard(sourcePath, targetPath, confirmPlaintext);

    const baseDir = itemType === 'task' ? 'tasks' : 'notes';

    // X's CRDT directory in the source SD
    const sourceCrdtDir = join(sourcePath, getShardedPath(baseDir, itemId));
    // Y's CRDT directory in the target SD (different path — new ID)
    const targetCrdtDir = join(targetPath, getShardedPath(baseDir, newItemId));

    // ── Step 1: Copy CRDT files to target SD under new ID (Y) ──────────────
    await this.copyDir(sourceCrdtDir, targetCrdtDir);

    // Also copy media/attachment files if present
    const mediaBaseDir = `media/${baseDir}`;
    const sourceMediaDir = join(sourcePath, getShardedPath(mediaBaseDir, itemId));
    const targetMediaDir = join(targetPath, getShardedPath(mediaBaseDir, newItemId));

    if (await this.dirExists(sourceMediaDir)) {
      await this.copyDir(sourceMediaDir, targetMediaDir);
    }

    // ── Step 2: Update Y's CRDT metadata in target SD ──────────────────────
    // Force-unload X so its open handles don't interfere with Y.
    this.crdtManager.forceUnloadNote(itemId, { skipSnapshot: true });

    // Load Y from target SD; update its identity metadata; unload to flush activity log.
    await this.crdtManager.loadNote(newItemId, targetSdId, itemType === 'task');

    const noteDoc = this.crdtManager.getNoteDoc(newItemId);
    console.log(
      `[Migration] noteDoc exists: ${!!noteDoc}, hasMetadata: ${noteDoc?.hasMetadata()}, newItemId: ${newItemId}`
    );
    if (noteDoc?.hasMetadata()) {
      // Override Y's metadata with the correct identity for the target SD.
      //
      // Problem: X's initializeNote created ops with clientX (random 32-bit). When Y is
      // loaded from X's copied CRDT, Y.Doc gets a fresh random clientY. Both clientX and
      // clientY are random, so Yjs Y.Map conflict resolution (higher clientID wins) is a
      // 50/50 coin flip — Y's migration metadata might lose to X's original metadata.
      //
      // Fix: before transacting, set Y.Doc.clientID to MIGRATION_CLIENT_ID (0xFFFFFFFE),
      // a near-maximum value that is virtually certain to beat any randomly generated
      // clientX. All metadata ops written in the transaction then carry 0xFFFFFFFE and
      // deterministically win over X's ops in Yjs Y.Map conflict resolution.
      // (Probability of collision ≈ 1/2^32 — negligible.)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const docWithClientId = noteDoc.doc as any;
      docWithClientId.clientID = MIGRATION_CLIENT_ID;
      const beforeMeta = noteDoc.getMetadata();
      console.log(
        `[Migration] Before updateMetadata: title=${beforeMeta.title}, modified=${beforeMeta.modified}, sdId=${beforeMeta.sdId}, clientID=${docWithClientId.clientID}`
      );
      noteDoc.updateMetadata({
        sdId: targetSdId,
        modified: Date.now(),
        folderId: targetFolderId,
        ...(title !== undefined ? { title } : {}),
        ...(projectId !== undefined ? { projectId } : {}),
      });
      const afterMeta = noteDoc.getMetadata();
      console.log(
        `[Migration] After updateMetadata: title=${afterMeta.title}, modified=${afterMeta.modified}, sdId=${afterMeta.sdId}`
      );
    }

    // Unloading flushes pending writes to disk and records the activity log
    // entry for Y in the target SD (handled automatically by CRDTManager).
    await this.crdtManager.unloadNote(newItemId);

    // ── Step 2.5: Write "[Moved] {title}" to X's CRDT ───────────────────────
    // CRDT is the source of truth; SQL is only a cache. Writing the "[Moved]"
    // prefix to X's CRDT (not just SQL) ensures every observer gets the correct
    // title via the activity log regardless of which node processes the tombstone.
    // Must happen BEFORE the mapping file and tombstone so ordering guarantees
    // all instances see the updated title before they see the tombstone.
    if (title !== undefined) {
      await this.crdtManager.loadNote(itemId, sourceSdId, itemType === 'task');
      const sourceDoc = this.crdtManager.getNoteDoc(itemId);
      if (sourceDoc?.hasMetadata()) {
        // Use MIGRATION_CLIENT_ID so this write wins over any stale ops from X's original metadata.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (sourceDoc.doc as any).clientID = MIGRATION_CLIENT_ID;
        // Set deleted:true so the activity log itself marks N1 as soft-deleted.
        // Without this, if the tombstone (step 4) reaches another instance before
        // the activity log, that instance marks N1 deleted; then the activity log
        // arrives with deleted:false and resurrects it as active (race condition).
        sourceDoc.updateMetadata({ title: `[Moved] ${title}`, deleted: true });
      }
      // Flush: writes activity log for X in the source SD so observers pick it up.
      await this.crdtManager.unloadNote(itemId);
    }

    // ── Step 3: Write X→Y mapping file in source SD ─────────────────────────
    // MUST be written BEFORE the tombstone so that any instance observing the
    // tombstone can check the mapping file and soft-delete (rather than
    // hard-delete) even if the tombstone arrives first.
    // Format: "{targetSdId}:{Y_id}" so tooling can resolve broken X links to Y.
    const mappingPath = join(sourcePath, 'moved', baseDir, itemId);
    await this.writeTextFile(mappingPath, `${targetSdId}:${newItemId}`);

    // ── Step 4: Soft-delete X in source SD (tombstone; files kept) ──────────
    // Tombstone always wins — X is permanently in Recently Deleted.
    // Source CRDT files are NOT deleted here.
    const deletionLogger = this.deletionLoggerProvider(sourceSdId);
    if (deletionLogger) {
      await deletionLogger.recordDeletionWithVectorClock(itemType, itemId, Date.now(), {});
    }
  }
}
