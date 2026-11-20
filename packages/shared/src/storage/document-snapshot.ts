/**
 * DocumentSnapshot - Encapsulates a Yjs document with its vector clock
 *
 * This class ensures that the Y.Doc and VectorClock are always properly paired.
 * The vector clock represents exactly which updates are contained in the document.
 *
 * Key invariants:
 * - Vector clock is ONLY updated when updates are applied to the document
 * - Vector clock and document state are always in sync
 * - Sequence numbers per instance must be contiguous (no gaps)
 */

import * as Y from 'yjs';
import type { UpdateOrigin } from '../crdt/update-origin.js';

/** Vector clock format stored with snapshots */
interface VectorClock {
  [instanceId: string]: {
    sequence: number;
    offset: number;
    file: string;
  };
}

/**
 * DocumentSnapshot encapsulates a Y.Doc and its vector clock.
 * Ensures they are always properly paired and in sync.
 */
export class DocumentSnapshot {
  private doc: Y.Doc;
  private vectorClock: VectorClock;
  private operationLock: Promise<void> = Promise.resolve();
  private undoManager: Y.UndoManager | null = null;

  private constructor(doc: Y.Doc, vectorClock: VectorClock) {
    this.doc = doc;
    this.vectorClock = vectorClock;

    // Note: UndoManager is not needed on the main process side.
    // The renderer's TipTap editor has its own UndoManager for undo/redo.
    this.undoManager = null;
  }

  /**
   * Create an empty DocumentSnapshot
   * @param guid Optional GUID for the Y.Doc (should match the noteId for consistent client IDs)
   */
  static createEmpty(guid?: string): DocumentSnapshot {
    const doc = new Y.Doc(guid ? { guid } : undefined);
    return new DocumentSnapshot(doc, {});
  }

  /**
   * Create a DocumentSnapshot from encoded state and vector clock
   * Used when loading from storage or DB cache
   * @param encodedState The Y.js state as a Uint8Array
   * @param vectorClock The vector clock representing what's in the state
   * @param guid Optional GUID for the Y.Doc (should match the noteId for consistent client IDs)
   */
  static fromStorage(
    encodedState: Uint8Array,
    vectorClock: VectorClock,
    guid?: string
  ): DocumentSnapshot {
    const doc = new Y.Doc(guid ? { guid } : undefined);
    Y.applyUpdate(doc, encodedState);
    return new DocumentSnapshot(doc, { ...vectorClock });
  }

  /**
   * Get read-only access to the Y.Doc
   * IMPORTANT: Do not modify the doc directly - use applyUpdate() instead
   */
  getDoc(): Y.Doc {
    return this.doc;
  }

  /**
   * Get a copy of the current vector clock
   */
  getVectorClock(): VectorClock {
    return { ...this.vectorClock };
  }

  /**
   * Get a snapshot for saving to storage
   * Returns encoded document state and vector clock
   *
   * CRITICAL: This method waits for any in-progress operations to complete
   * to ensure the doc and vector clock are captured atomically.
   */
  async getSnapshot(): Promise<{ state: Uint8Array; vectorClock: VectorClock }> {
    // Wait for any in-progress operations to complete
    await this.operationLock;

    // Capture both at the same moment - no operations can interleave
    return {
      state: Y.encodeStateAsUpdate(this.doc),
      vectorClock: { ...this.vectorClock },
    };
  }

  /**
   * Apply a single update to the document with strict sequence validation
   *
   * This is the ONLY way to modify the document and vector clock.
   * Ensures sequence numbers are contiguous per instance.
   *
   * @param update - The Yjs update bytes to apply
   * @param instanceId - The instance that generated this update
   * @param sequence - The sequence number from storage
   * @param offset - The byte offset in the log file
   * @param file - The log file name
   * @param origin - Optional origin to pass to Y.applyUpdate (e.g., 'ipc' to prevent double writes)
   * @throws Error if sequence number is not the next expected sequence
   */
  applyUpdate(
    update: Uint8Array,
    instanceId: string,
    sequence: number,
    offset: number,
    file: string,
    origin?: UpdateOrigin
  ): void {
    // Validate sequence is next in order for this instance
    const current = this.vectorClock[instanceId];
    const expectedSequence = current ? current.sequence + 1 : 1;

    if (sequence !== expectedSequence) {
      throw new Error(
        `Sequence violation for instance ${instanceId}: expected ${expectedSequence}, got ${sequence}`
      );
    }

    // Apply update to document with origin so listeners can distinguish the source
    // When origin is 'ipc', the doc.on('update') listener in CRDTManager will skip
    // calling handleUpdate() to prevent double writes
    Y.applyUpdate(this.doc, update, origin);

    // Update vector clock atomically
    this.vectorClock[instanceId] = { sequence, offset, file };
  }

  /**
   * Replace the entire document state and vector clock
   * Used when reloading a note from storage (e.g., after ActivitySync)
   *
   * This is more efficient than creating a new DocumentSnapshot object.
   */
  replaceWith(encodedState: Uint8Array, vectorClock: VectorClock): void {
    // Get the current doc's guid before destroying it
    const currentGuid = this.doc.guid;

    // Clear current doc
    this.doc.destroy();

    // CRITICAL: Recreate with the same guid to maintain consistent client IDs
    this.doc = new Y.Doc(currentGuid ? { guid: currentGuid } : undefined);

    // Apply new state with 'reload' origin to suppress persistence in update handlers
    Y.applyUpdate(this.doc, encodedState, 'reload');

    // Replace vector clock
    this.vectorClock = { ...vectorClock };
  }

  /**
   * Update the vector clock without modifying the document
   * Used after applying incremental updates directly to the doc
   * CRITICAL: Only call this when you're certain the doc state matches the vector clock
   * @param vectorClock The new vector clock to set
   */
  updateVectorClock(vectorClock: VectorClock): void {
    this.vectorClock = { ...vectorClock };
  }

  /**
   * Record that an update was applied externally to the document
   * Used when the Y.Doc was modified via its 'update' event (already applied)
   *
   * This method updates the vector clock to reflect an update that was already
   * applied to the doc by Yjs. This is needed for the handleUpdate() flow where
   * the renderer modifies the shared Y.Doc and we receive the update via the
   * 'update' event handler.
   *
   * CRITICAL: This method uses a lock to prevent getSnapshot() from reading
   * while the vector clock is being updated.
   *
   * @param instanceId The instance that generated this update
   * @param sequence The sequence number from storage
   * @param offset The byte offset in the log file
   * @param file The log file name
   * @throws Error if sequence number is not the next expected sequence
   */
  async recordExternalUpdate(
    instanceId: string,
    sequence: number,
    offset: number,
    file: string
  ): Promise<void> {
    // Chain this operation onto the lock and await it
    const result = this.operationLock.then(() => {
      // Validate sequence is next in order for this instance
      const current = this.vectorClock[instanceId];
      const expectedSequence = current ? current.sequence + 1 : 1;

      if (sequence !== expectedSequence) {
        // Race condition defence: syncFromOtherInstances may have already advanced
        // the vector clock to this exact sequence by reading the just-written CRDT log
        // from disk before handleUpdate had a chance to call recordExternalUpdate.
        // In that case the on-disk and in-memory state are already consistent;
        // accept the duplicate notification silently rather than breaking the lock chain.
        if (current && sequence === current.sequence) {
          return; // Already at this sequence — benign race with syncFromOtherInstances
        }
        throw new Error(
          `Sequence violation for instance ${instanceId}: expected ${expectedSequence}, got ${sequence}`
        );
      }

      // Update vector clock (doc was already modified externally)
      this.vectorClock[instanceId] = { sequence, offset, file };
    });

    // Keep the lock itself always resolving, even when this operation rejects, so a
    // single violation (gh#95) can't permanently wedge every future call onto an
    // already-rejected promise (where .then(cb) skips cb and just re-throws the same
    // stale error forever). The rejection is still delivered to THIS call's caller below.
    this.operationLock = result.catch(() => undefined);

    return result;
  }

  /**
   * Clean up resources
   * Call this when the document is no longer needed
   */
  destroy(): void {
    if (this.undoManager) {
      this.undoManager.destroy();
      this.undoManager = null;
    }
    this.doc.destroy();
  }
}
