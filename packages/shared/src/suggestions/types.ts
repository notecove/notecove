/**
 * Suggestion System Types
 *
 * Types for the "Suggest Changes" mode — a tracked-changes workflow
 * where edits appear as reviewable suggestions rather than direct edits.
 *
 * Suggestions are stored in NoteDoc as a Y.Map keyed by suggestion ID,
 * parallel to the comments system. The TipTap SuggestionMark extension
 * stores the suggestionId as a mark attribute on the text content.
 *
 * @see plans/collaboration-mode/FEATURE.md
 */

import { generateCompactId } from '../utils/uuid-encoding.js';

type UUID = string;

/**
 * The type of a suggestion:
 * - insert: new text was added (shown with green background)
 * - delete: text was removed (shown with red strikethrough)
 * - replace: selected text was replaced (combined delete+insert)
 */
export type SuggestionType = 'insert' | 'delete' | 'replace';

/**
 * The review status of a suggestion.
 */
export type SuggestionStatus = 'pending' | 'accepted' | 'rejected';

/**
 * A tracked-changes suggestion anchored to a text range in a note.
 *
 * The mark in the TipTap document stores only the suggestionId.
 * This record stores the rich metadata (author, content, status).
 */
export interface SuggestionThread {
  /** Unique identifier */
  id: UUID;

  /** Parent note ID */
  noteId: UUID;

  /** Type of edit this suggestion represents */
  type: SuggestionType;

  /** Author's profile ID (null if user profile was not set) */
  authorId: string | null;

  /** Author's display name at creation time (null if not set) */
  authorName: string | null;

  /** Author's @handle at creation time (null if not set) */
  authorHandle: string | null;

  /** Creation timestamp (ms since epoch) */
  created: number;

  /** Last modification timestamp (ms since epoch) */
  modified: number;

  /**
   * Text before the edit.
   * Empty string for pure insert suggestions.
   */
  originalText: string;

  /**
   * Text after the edit.
   * Empty string for pure delete suggestions.
   */
  replacementText: string;

  /** Current review status */
  status: SuggestionStatus;

  /** Profile ID of who accepted/rejected (if resolved) */
  resolvedBy?: string | null;

  /** Timestamp when accepted/rejected (if resolved) */
  resolvedAt?: number | null;
}

/**
 * Data for creating a new suggestion (without generated fields).
 */
export type CreateSuggestionData = Omit<SuggestionThread, 'id'>;

/**
 * Generate a compact ID for a new suggestion.
 */
export function generateSuggestionId(): UUID {
  return generateCompactId();
}
