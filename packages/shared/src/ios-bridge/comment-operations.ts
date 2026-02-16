/**
 * iOS Bridge Comment Operations
 *
 * Comment thread/reply CRDT operations for the iOS bridge.
 */

import * as Y from 'yjs';
import { generateCompactId } from '../utils/uuid-encoding.js';
import type {
  SerializedCommentThread,
  SerializedCommentReply,
  SerializedCommentReaction,
} from './types.js';
import { uint8ArrayToBase64 } from './utils.js';
import {
  serializeCommentThread,
  deserializeCommentThread,
  serializeCommentReply,
  serializeCommentReaction,
} from './comment-serialization.js';
import { openNotes } from './state.js';

/**
 * Get all comment threads for a note.
 */
export function getCommentThreads(noteId: string): SerializedCommentThread[] {
  console.log('[ios-bridge] getCommentThreads called for note:', noteId);
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    console.log('[ios-bridge] getCommentThreads: note not open');
    throw new Error(`Note ${noteId} is not open`);
  }

  // Debug: check comments map size directly
  console.log('[ios-bridge] getCommentThreads: comments Y.Map size:', noteDoc.comments.size);

  const threads = noteDoc.getCommentThreads();
  console.log('[ios-bridge] getCommentThreads: found', threads.length, 'threads');
  if (threads.length > 0) {
    console.log(
      '[ios-bridge] getCommentThreads: first thread id:',
      threads[0].id,
      'noteId:',
      threads[0].noteId
    );
  }
  return threads.map(serializeCommentThread);
}

/**
 * Get all replies for a comment thread.
 */
export function getCommentReplies(noteId: string, threadId: string): SerializedCommentReply[] {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }
  const replies = noteDoc.getReplies(threadId);
  return replies.map(serializeCommentReply);
}

/**
 * Get all reactions for a comment thread.
 */
export function getCommentReactions(noteId: string, threadId: string): SerializedCommentReaction[] {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }
  const reactions = noteDoc.getReactions(threadId);
  return reactions.map(serializeCommentReaction);
}

/**
 * Add a new comment thread.
 */
export function addCommentThread(
  noteId: string,
  thread: Omit<SerializedCommentThread, 'id'>
): { threadId: string; updateBase64: string } {
  console.log('[ios-bridge] addCommentThread: noteId=', noteId);
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    console.log('[ios-bridge] addCommentThread: note not open');
    throw new Error(`Note ${noteId} is not open`);
  }
  console.log('[ios-bridge] addCommentThread: note is open, deserializing thread');
  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  const deserialized = deserializeCommentThread(thread);
  console.log('[ios-bridge] addCommentThread: adding thread to NoteDoc');
  const threadId = noteDoc.addCommentThread(deserialized);
  console.log('[ios-bridge] addCommentThread: created threadId=', threadId);

  // Get only the delta (not full state)
  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { threadId, updateBase64 };
}

/**
 * Update a comment thread (content, resolved status).
 */
export function updateCommentThread(
  noteId: string,
  threadId: string,
  updates: Partial<
    Pick<SerializedCommentThread, 'content' | 'resolved' | 'resolvedBy' | 'resolvedAt'>
  >
): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }
  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.updateCommentThread(threadId, updates);

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Delete a comment thread.
 */
export function deleteCommentThread(noteId: string, threadId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.deleteCommentThread(threadId);

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Add a reply to a comment thread.
 */
export function addCommentReply(
  noteId: string,
  threadId: string,
  reply: Omit<SerializedCommentReply, 'id' | 'threadId'>
): { replyId: string; updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }
  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  const replyId = noteDoc.addReply(threadId, {
    threadId,
    ...reply,
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { replyId, updateBase64 };
}

/**
 * Update a comment reply.
 */
export function updateCommentReply(
  noteId: string,
  threadId: string,
  replyId: string,
  content: string
): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.updateReply(threadId, replyId, { content });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Delete a comment reply.
 */
export function deleteCommentReply(noteId: string, threadId: string, replyId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.deleteReply(threadId, replyId);

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Add a reaction to a comment thread or reply.
 */
export function addCommentReaction(
  noteId: string,
  reaction: Omit<SerializedCommentReaction, 'id'>
): { reactionId: string; updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  // For thread reactions, targetId is the threadId. For reply reactions, targetId is the replyId
  // and we need the thread containing it - for now we only support thread reactions
  const threadId = reaction.targetType === 'thread' ? reaction.targetId : reaction.targetId;
  const reactionId = noteDoc.addReaction(threadId, reaction);

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { reactionId, updateBase64 };
}

/**
 * Remove a reaction.
 */
export function removeCommentReaction(
  noteId: string,
  threadId: string,
  reactionId: string
): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.removeReaction(threadId, reactionId);

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return uint8ArrayToBase64(update);
}

/**
 * Generate a unique comment ID.
 */
export function generateCommentId(): string {
  return generateCompactId();
}
