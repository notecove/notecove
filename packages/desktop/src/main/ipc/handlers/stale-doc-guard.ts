/**
 * Shared "stale live doc" read-modify-write guard (gh#92; gh#131 code review
 * Finding - Concurrency, applied project-wide). Originally written only for
 * CLI REST routes in cli-server.ts, extracted here so desktop IPC mutation
 * handlers that edit note/task/channel content can share the identical
 * protection instead of risking the same silent-overwrite bug class issue #12
 * exists to prevent: an in-memory doc that is missing updates already flushed
 * to disk (e.g. by another NoteCove instance or the CLI) gets edited, and the
 * edit silently overwrites current content with stale content.
 */

import type * as Y from 'yjs';
import type { HandlerContext } from './types';
import { liveDocMissesDiskState } from '../../cli-server/live-doc-freshness.js';

export type StaleDocItemKind = 'note' | 'task' | 'channel';

/**
 * True when the live doc is missing updates that are already in the item's log
 * files. Read-modify-write handlers must refuse to run against such a doc.
 * If the logs cannot be read or compared, we cannot prove freshness — fail
 * closed (report stale) rather than risk the silent-overwrite class of bug
 * issue #12 exists to prevent (gh#92). The caller (resolveLiveDocForEdit) then
 * attempts a reload-and-merge and only refuses the edit outright if that also
 * fails, so a transient read error here costs a retry, not silent data loss.
 */
export async function isLiveDocStale(
  ctx: HandlerContext,
  itemId: string,
  sdId: string,
  itemKind: StaleDocItemKind,
  liveDoc: Y.Doc
): Promise<boolean> {
  try {
    const diskDoc = await ctx.storageManager.readDiskState(sdId, itemId, itemKind);
    try {
      return liveDocMissesDiskState(liveDoc, diskDoc);
    } finally {
      diskDoc.destroy();
    }
  } catch (err) {
    console.warn(`[stale-doc-guard] Could not check ${itemId} for staleness against disk:`, err);
    return true;
  }
}

/**
 * Known-transient fs/sync error signatures (mirrors CrdtManager.loadNoteWithRetry's
 * classification) — distinguishes "disk was mid-write, try again later" from an
 * error that more likely indicates genuine log corruption, so the console log for
 * reloadNote()/reloadChannel() failures in resolveLiveDocForEdit points the
 * operator the right way.
 */
function isTransientReloadError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes('Truncated record') ||
    message.includes('Truncated header') ||
    message.includes('incomplete') ||
    message.includes('still being written') ||
    message.includes('ENOENT')
  );
}

/**
 * Result of resolveLiveDocForEdit(): either the doc to proceed editing with,
 * or a message describing why the edit must be refused (gh#92). A
 * discriminated return, rather than an `undefined` sentinel plus a reply
 * side effect buried inside resolveLiveDocForEdit, so a caller can't
 * mistakenly proceed past a refusal. Callers translate `message` into
 * whatever error-signaling convention they use (HTTP status/body, thrown
 * Error, `{success, error}` return value, etc).
 */
export type ResolveLiveDocForEditResult = { ok: true; doc: Y.Doc } | { ok: false; message: string };

function staleDocRefusalMessage(kind: StaleDocItemKind, itemId: string): string {
  return (
    `Refusing to edit: the in-memory copy of this ${kind} is missing changes that are ` +
    `already on disk, and merging the current disk state into it failed, so this edit ` +
    `could overwrite current content with stale content. Nothing was changed. ` +
    `(${kind} ${itemId}; retry shortly, sync may still be catching up; if it persists, ` +
    `restart Notecove to reload it from disk)`
  );
}

/**
 * Resolves the live doc to use for a read-modify-write edit (gh#92). If the
 * doc is stale (missing updates already on disk), merges fresh disk state
 * into it via CrdtManager.reloadNote()/reloadChannel() — reusing the same
 * CRDT-merge machinery those use for cross-instance sync (Y.applyUpdate is
 * commutative/idempotent, so this is lossless regardless of which side was
 * ahead) — and returns the post-merge doc instead of refusing the edit.
 * Only falls back to refusal if the merge itself fails or the doc can't be
 * re-fetched afterward, since proceeding against a doc we couldn't prove
 * fresh risks the exact silent-overwrite issue #12 exists to prevent.
 */
export async function resolveLiveDocForEdit(
  ctx: HandlerContext,
  itemId: string,
  sdId: string,
  itemKind: StaleDocItemKind,
  doc: Y.Doc,
  options?: {
    /**
     * Re-checked after the (awaited) staleness check and before attempting
     * the reload-merge, so a caller whose context can be torn down mid-flight
     * (e.g. the CLI server's module-level handlerContext on shutdown) can
     * refuse rather than merge/mutate against a context that is no longer
     * live. Callers whose ctx can't go stale mid-call (IPC handlers, which
     * receive ctx as a plain argument, not a nullable global) can omit this.
     */
    isStillLive?: () => boolean;
  }
): Promise<ResolveLiveDocForEditResult> {
  if (!(await isLiveDocStale(ctx, itemId, sdId, itemKind, doc))) {
    return { ok: true, doc };
  }
  if (options?.isStillLive && !options.isStillLive()) {
    return { ok: false, message: staleDocRefusalMessage(itemKind, itemId) };
  }
  try {
    if (itemKind === 'channel') {
      await ctx.crdtManager.reloadChannel(itemId, sdId);
    } else {
      await ctx.crdtManager.reloadNote(itemId);
    }
  } catch (err) {
    if (isTransientReloadError(err)) {
      console.warn(
        `[stale-doc-guard] Failed to merge stale doc for ${itemId} from disk due to a transient error (will refuse this edit; a later retry should succeed):`,
        err
      );
    } else {
      console.error(
        `[stale-doc-guard] Failed to merge stale doc for ${itemId} from disk; this does not look transient — run crdt-health to check for log corruption:`,
        err
      );
    }
    return { ok: false, message: staleDocRefusalMessage(itemKind, itemId) };
  }
  const mergedDoc =
    itemKind === 'channel'
      ? ctx.crdtManager.getChannelDoc(itemId)?.doc
      : ctx.crdtManager.getDocument(itemId);
  if (!mergedDoc) {
    return { ok: false, message: staleDocRefusalMessage(itemKind, itemId) };
  }
  return { ok: true, doc: mergedDoc };
}
