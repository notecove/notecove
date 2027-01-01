/**
 * Shared chat-channel history transcript/diff rendering, used by both the
 * desktop IPC history handlers (chat-channel-history-handlers.ts) and the
 * CLI REST history routes (cli-server.ts) so the two surfaces can't drift
 * apart on what a channel's historical transcript/diff looks like (gh#131
 * code review Finding - Code Smells / Responsibility, High: these were
 * previously copy-pasted near-verbatim in both files and had already
 * diverged — chat-channel-history-handlers.ts additionally filtered no-op
 * update sessions out of its session list via filterToContentChangingUpdates,
 * which cli-server.ts's equivalent route never did).
 *
 * messageSignature/filterToContentChangingUpdates are exported here too
 * (not just channelDocToTranscript/computeChannelHistoryDiff) so that
 * whichever surface(s) should apply that filtering can share one
 * implementation, rather than each hand-rolling it again.
 */
import * as Y from 'yjs';
import * as path from 'path';
import { diffChars } from 'diff';
import { ChannelDoc, getShardedPath, type EntityId } from '@notecove/shared';
import { chatMessagePlainText, chatMessageMarkdown } from '@notecove/shared/chat';
import type { DiffResult, DiffHunk, HistoryUpdate } from '@notecove/shared/history';
import type { HandlerContext } from './ipc/handlers/types';
import type { SqliteDatabase } from './database';

/**
 * Get the logs directory for a chat channel using the sharded storage layout.
 * Mirrors getItemLogsDir in history-handlers.ts, but channels are a third,
 * separately-sharded item type (baseDir 'channels'), not a note/task.
 */
export function getChannelHistoryLogsDir(sdPath: string, channelId: EntityId): string {
  const shardedPath = getShardedPath('channels', channelId);
  return path.join(sdPath, shardedPath.replace(/\/$/, ''), 'logs');
}

export async function getPendingChannelHistoryUpdates(
  database: HandlerContext['database'],
  channelId: EntityId
): Promise<HistoryUpdate[]> {
  const repo = (database as SqliteDatabase).getPeerPendingUpdatesRepository();
  const rows = await repo.getByItem(channelId, 'chat_channel');
  return rows.map((row) => ({
    instanceId: row.senderInstanceId,
    timestamp: row.receivedAt,
    sequence: row.senderSequence,
    data: row.updateData,
  }));
}

/**
 * Render a channel's reconstructed historical doc to a deterministic
 * transcript string, via the given per-message/reply renderer. Not reusable
 * with computeTextDiff (note-shaped: a ProseMirror XmlFragment) — a channel
 * doc is a `messages` Y.Map, so this is a hand-written channel analogue,
 * using the same ChannelDoc API the live channel code uses, with sorting
 * borrowed from buildChannelTranscript's (SQLite-cache-based, export-only)
 * convention so the same channel always diffs byte-identically.
 */
export function channelDocToTranscript(
  doc: Y.Doc,
  channelId: EntityId,
  render: (entry: { content: string; contentJson?: string | null }) => string
): string {
  const channelDoc = new ChannelDoc(channelId, doc);
  const messages = channelDoc
    .getMessages()
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  const lines: string[] = [];
  for (const m of messages) {
    lines.push(`${m.authorName} (${new Date(m.created).toISOString()}):`);
    lines.push(m.deleted ? '[deleted]' : render(m));
    for (const r of channelDoc.getReplies(m.id)) {
      lines.push(`  > ${r.authorName} (${new Date(r.created).toISOString()}): ${render(r)}`);
    }
    const reactions = channelDoc.getReactions(m.id);
    if (reactions.length > 0) {
      lines.push(`  (${reactions.map((reaction) => reaction.emoji).join(' ')})`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Compute a character-level diff between two historical states of a chat
 * channel. See channelDocToTranscript for why this can't reuse
 * computeTextDiff.
 */
export function computeChannelHistoryDiff(
  docA: Y.Doc,
  docB: Y.Doc,
  channelId: EntityId
): DiffResult {
  const textA = channelDocToTranscript(docA, channelId, chatMessagePlainText);
  const textB = channelDocToTranscript(docB, channelId, chatMessagePlainText);
  const markdownA = channelDocToTranscript(docA, channelId, chatMessageMarkdown);
  const markdownB = channelDocToTranscript(docB, channelId, chatMessageMarkdown);

  const changes = diffChars(textA, textB);
  const hunks: DiffHunk[] = [];
  for (const change of changes) {
    if (change.added) {
      hunks.push({ type: 'insert', text: change.value });
    } else if (change.removed) {
      hunks.push({ type: 'delete', text: change.value });
    }
  }

  return { textA, textB, markdownA, markdownB, hunks };
}

/**
 * Deterministic signature of everything channelDocToTranscript renders for a
 * channel, used to detect whether an update actually changed the visible
 * transcript (vs. e.g. the channel-creation transaction, which only sets
 * name/participants and adds no messages).
 */
export function messageSignature(channelDoc: ChannelDoc): string {
  const messages = channelDoc
    .getMessages()
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  return JSON.stringify(
    messages.map((m) => ({
      id: m.id,
      content: m.content,
      deleted: m.deleted,
      editedAt: m.editedAt,
      replies: channelDoc.getReplies(m.id).map((r) => ({ id: r.id, content: r.content })),
      reactions: channelDoc.getReactions(m.id).map((r) => `${r.emoji}:${r.authorId}`),
    }))
  );
}

/**
 * Drop updates that don't change any message-visible content (e.g. the
 * channel-creation transaction, which only sets name/participants and adds
 * no messages) so a session scrubber's earliest stop is the first update
 * that actually changes the transcript, not an empty channel shell.
 */
export function filterToContentChangingUpdates(
  updates: HistoryUpdate[],
  channelId: EntityId
): HistoryUpdate[] {
  const doc = new Y.Doc();
  let prevSignature = messageSignature(new ChannelDoc(channelId, doc));
  const kept: HistoryUpdate[] = [];
  for (const update of updates) {
    Y.applyUpdate(doc, update.data);
    const signature = messageSignature(new ChannelDoc(channelId, doc));
    if (signature !== prevSignature) {
      kept.push(update);
      prevSignature = signature;
    }
  }
  return kept;
}
