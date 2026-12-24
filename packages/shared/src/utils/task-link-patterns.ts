/**
 * Task Link Pattern Utilities
 *
 * Implements parsing and formatting for task link syntax in the editor.
 * Task links use the format: [[T:taskId|Title Text]]
 *
 * Examples:
 * - [[T:7zjn42r72k7cgzy589m7jy7f7f|Fix login bug]] - Base32 ID with title
 * - [[T:VQ6EAOKbQdSnFkRmVUQAAA|Update dashboard]] - Legacy Base64 ID with title
 *
 * The T: prefix distinguishes task links from inter-note links which use [[note-id|title]].
 * The title after the pipe is a snapshot at insertion time, used as fallback for deleted tasks.
 */

import type { EntityId } from '../types.js';
import { sanitizeLinkTitle } from './link-title.js';

/**
 * Parsed task link components
 */
export interface ParsedTaskLink {
  /** Full task ID (26-char Base32 or 22-char legacy Base64) */
  taskId: string;
  /** Task title at time of link insertion (fallback for deleted tasks) */
  title: string;
}

/**
 * Regex pattern for matching task links in text.
 *
 * Pattern: [[T:taskId|title]] or [[t:taskId|title]] (case-insensitive T)
 * - T: or t: - required prefix to distinguish from note links
 * - taskId: Base32 (26 chars, lowercase alphanumeric) or Base64url (22 chars) task ID
 * - |: pipe separator
 * - title: one or more characters (the task title, may contain pipes)
 *
 * Capture groups:
 * - Group 1: Task ID
 * - Group 2: Title text
 */
export const TASK_LINK_PATTERN = /\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|([^\]]+(?:\][^\]]+)*)\]\]/g;

/**
 * Parse a task link string into its components.
 *
 * @param linkText The full link text including brackets, e.g., "[[T:taskId|Title]]"
 * @returns ParsedTaskLink with taskId and title, or null if invalid
 */
export function parseTaskLink(linkText: string): ParsedTaskLink | null {
  // Input validation
  if (!linkText || typeof linkText !== 'string') {
    return null;
  }

  // Create a non-global regex for single match
  const regex = /\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|([^\]]+(?:\][^\]]+)*)\]\]/;
  const match = regex.exec(linkText);

  if (!match) {
    return null;
  }

  const [, taskId, title] = match;

  if (!taskId || !title) {
    return null;
  }

  return {
    taskId,
    title,
  };
}

/**
 * Check if a string is a valid task link syntax.
 *
 * @param str String to check
 * @returns true if it matches the task link pattern
 */
export function isTaskLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }

  const regex = /^\s*\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|([^\]]+(?:\][^\]]+)*)\]\]\s*$/;
  return regex.test(str);
}

/**
 * Format a task link syntax string from components.
 *
 * @param taskId The full task ID (Base32 or legacy Base64)
 * @param title The task title to embed
 * @returns Formatted task link string, e.g., "[[T:taskId|Title]]"
 */
export function formatTaskLinkSyntax(taskId: string, title: string): string {
  return `[[T:${taskId}|${sanitizeLinkTitle(title)}]]`;
}

/**
 * Regex pattern for matching near-miss task links — structurally valid [[T:id|title]]
 * patterns where the ID is NOT a valid length (not 22 or 26 chars).
 *
 * These are links that look like they were meant to be task links but have a
 * malformed ID (e.g., 27 chars due to a slug processing error).
 *
 * Uses a negative lookahead to exclude IDs that are exactly 22 or 26 chars
 * (which would be valid Base64 or Base32 IDs).
 *
 * Capture groups:
 * - Group 1: The malformed task ID
 * - Group 2: Title text
 */
export const TASK_LINK_NEAR_MISS_PATTERN =
  /\[\[[Tt]:(?=[A-Za-z0-9_-])([A-Za-z0-9_-]{1,21}|[A-Za-z0-9_-]{23,25}|[A-Za-z0-9_-]{27,})\|([^\]]+(?:\][^\]]+)*)\]\]/g;

/**
 * Check if a string looks like a task link but has an invalid ID length.
 *
 * @param str String to check
 * @returns true if it matches the near-miss pattern (structurally valid but wrong ID length)
 */
export function isNearMissTaskLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }

  const regex =
    /^\s*\[\[[Tt]:(?=[A-Za-z0-9_-])([A-Za-z0-9_-]{1,21}|[A-Za-z0-9_-]{23,25}|[A-Za-z0-9_-]{27,})\|([^\]]+(?:\][^\]]+)*)\]\]\s*$/;
  return regex.test(str);
}

/**
 * Extract all task link task IDs from text.
 *
 * @param text Plain text content
 * @returns Array of unique task IDs that are linked to
 */
export function extractTaskLinks(text: string): EntityId[] {
  if (text === null || text === undefined || typeof text !== 'string') {
    return [];
  }

  const taskIds = new Set<EntityId>();
  const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);

  let match;
  while ((match = regex.exec(text)) !== null) {
    const id = match[1];
    if (!id) continue;
    taskIds.add(id);
  }

  return Array.from(taskIds);
}

/**
 * A run of adjacent inline text, e.g. one ProseMirror text node.
 * A text node carrying the code mark has `code: true`.
 */
export interface TextSegment {
  text: string;
  /** Document position of the first character of `text` */
  pos: number;
  code?: boolean;
}

/** Piece of a task link's title, preserving whether it was inline code */
export interface TaskLinkTitleSegment {
  text: string;
  code: boolean;
}

export interface TaskLinkMatch {
  /** Document position of the opening `[[` */
  from: number;
  /** Document position just after the closing `]]` */
  to: number;
  taskId: string;
  /** Title as plain text */
  title: string;
  /** Title split on mark boundaries, so inline code can be rendered as code */
  titleSegments: TaskLinkTitleSegment[];
}

/**
 * Find task links in a run of adjacent text segments.
 *
 * Inline formatting (notably backticks in a title) splits a link across several
 * text nodes, so matching each node on its own misses it. Segments must be
 * contiguous (one textblock, no non-text inline nodes in between); callers split
 * runs at non-text nodes.
 */
export function findTaskLinksInSegments(segments: readonly TextSegment[]): TaskLinkMatch[] {
  const joined = segments.map((s) => s.text).join('');
  if (!joined) return [];

  // Map an offset in `joined` to a document position
  const toPos = (offset: number, preferEnd: boolean): number => {
    let start = 0;
    for (const seg of segments) {
      const end = start + seg.text.length;
      if (offset < end || (preferEnd && offset === end)) return seg.pos + (offset - start);
      start = end;
    }
    const last = segments[segments.length - 1];
    return last ? last.pos + last.text.length : 0;
  };

  const results: TaskLinkMatch[] = [];
  const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);
  let match;
  while ((match = regex.exec(joined)) !== null) {
    const taskId = match[1];
    const title = match[2];
    if (!taskId || !title) continue;

    const start = match.index;
    const end = start + match[0].length;
    const titleStart = start + match[0].length - 2 - title.length;

    const titleSegments: TaskLinkTitleSegment[] = [];
    let segStart = 0;
    for (const seg of segments) {
      const segEnd = segStart + seg.text.length;
      const from = Math.max(segStart, titleStart);
      const to = Math.min(segEnd, titleStart + title.length);
      if (from < to) {
        const text = joined.slice(from, to);
        const code = seg.code === true;
        const prev = titleSegments[titleSegments.length - 1];
        if (prev && prev.code === code) prev.text += text;
        else titleSegments.push({ text, code });
      }
      segStart = segEnd;
    }

    results.push({
      from: toPos(start, false),
      to: toPos(end, true),
      taskId,
      title,
      titleSegments,
    });
  }
  return results;
}

/**
 * Split a task title on `inline code` spans so they can be rendered as code.
 * Unbalanced backticks are left as literal text.
 */
export function splitInlineCode(title: string): TaskLinkTitleSegment[] {
  const segments: TaskLinkTitleSegment[] = [];
  const regex = /`([^`]+)`/g;
  let last = 0;
  let match;
  while ((match = regex.exec(title)) !== null) {
    if (match.index > last) segments.push({ text: title.slice(last, match.index), code: false });
    segments.push({ text: match[1] ?? '', code: true });
    last = match.index + match[0].length;
  }
  if (last < title.length) segments.push({ text: title.slice(last), code: false });
  return segments;
}

/** Minimal shape of a ProseMirror JSON inline node */
interface InlineJsonNode {
  type?: string;
  text?: string;
  marks?: { type: string }[];
}

/**
 * Merge text nodes that together form one task link into a single text node.
 *
 * For renderers that walk ProseMirror JSON and tokenize each text node on its own.
 * Code-marked parts of the title are re-wrapped in backticks (see splitInlineCode) so
 * the chip can still render them as code. Text outside the link keeps its own marks.
 */
export function mergeSplitTaskLinkNodes<T extends InlineJsonNode>(nodes: readonly T[]): T[] {
  const out: T[] = [];
  let run: T[] = [];

  const flush = (): void => {
    if (run.length === 0) return;
    // Offsets of each node within the joined run text
    const starts: number[] = [];
    let offset = 0;
    for (const n of run) {
      starts.push(offset);
      offset += (n.text ?? '').length;
    }
    const matches = findTaskLinksInSegments(
      run.map((n, i) => ({ text: n.text ?? '', pos: starts[i] ?? 0 }))
    );
    const first = (pos: number): number =>
      starts.findIndex((s, i) => pos < s + (run[i]?.text ?? '').length);
    const spanning = matches.filter((m) => first(m.from) !== first(m.to - 1));

    if (spanning.length === 0) {
      out.push(...run);
      run = [];
      return;
    }

    let cursor = 0; // run-text offset up to which nodes have been emitted
    for (const m of spanning) {
      for (const [i, n] of run.entries()) {
        const s = starts[i] ?? 0;
        const e = s + (n.text ?? '').length;
        const from = Math.max(s, cursor);
        const to = Math.min(e, m.from);
        if (from < to) out.push({ ...n, text: (n.text ?? '').slice(from - s, to - s) });
      }
      const merged = run
        .map((n, i) => {
          const s = starts[i] ?? 0;
          const e = s + (n.text ?? '').length;
          const text = (n.text ?? '').slice(Math.max(m.from, s) - s, Math.min(m.to, e) - s);
          const isCode = n.marks?.some((mk) => mk.type === 'code') === true;
          return text && isCode && m.from <= s ? `\`${text}\`` : text;
        })
        .join('');
      out.push({ type: 'text', text: merged } as T);
      cursor = m.to;
    }
    for (const [i, n] of run.entries()) {
      const s = starts[i] ?? 0;
      const e = s + (n.text ?? '').length;
      const from = Math.max(s, cursor);
      if (from < e) out.push({ ...n, text: (n.text ?? '').slice(from - s) });
    }
    run = [];
  };

  for (const n of nodes) {
    if (n.type === 'text' && n.text) run.push(n);
    else {
      flush();
      out.push(n);
    }
  }
  flush();
  return out;
}
