/**
 * Ticket Autolink Scanner
 *
 * Pure text-scanning logic for gh#130: detecting bare "PROJECT-xyz" ticket-slug
 * references typed or pasted as plain prose (as opposed to the explicit [[T:id|title]]
 * syntax handled by task-link-patterns.ts), so they can be turned into real task links.
 *
 * This module has no I/O: callers pass in the set of project slug prefixes they already
 * know about, and separately resolve each candidate's partial id against real tasks
 * (see task-slug.ts's parseTaskSlug/createSlugMatcher for that resolution logic, and
 * decideTicketAutolink below for turning a match count into an action).
 */

import type { SlugResolutionResult } from './task-slug.js';
import { formatTaskLinkSyntax } from './task-link-patterns.js';

/** A single "PROJECT-partialId" token found in free text, not yet resolved to a task. */
export interface TicketSlugCandidate {
  /** Offset of the first character of `raw` within the scanned text */
  from: number;
  /** Offset just past the last character of `raw` within the scanned text */
  to: number;
  /** The exact substring matched, e.g. "FOO-abc123" */
  raw: string;
  /** Project slug prefix, lowercased, e.g. "foo" */
  projectSlugPrefix: string;
  /** The partial id typed after the hyphen, in its original case, e.g. "abc123" */
  partialId: string;
}

/** Outcome of resolving a candidate's partial id against real tasks. */
export type TicketAutolinkDecision = 'none' | 'auto-link' | 'ambiguous';

/** Minimum characters required after the hyphen for a token to become a candidate at all. */
const MIN_PARTIAL_ID_LENGTH = 3;

/**
 * Crockford Base32 alphabet, case-insensitive, excluding the ambiguous letters i/l/o/u
 * (see id-generation.ts's CROCKFORD_BASE32_ALPHABET). Scanning with this narrower class
 * - rather than task-slug.ts's permissive [A-Za-z0-9_-]+ used once a slug string is
 * already known to be a slug - sharply reduces false positives when scanning arbitrary
 * prose for candidates in the first place.
 */
const CANDIDATE_PATTERN = /\b([a-z][a-z0-9_]{0,9})-([0-9a-hj-km-np-tv-z]{3,})\b/gi;

const BRACKET_SPAN_PATTERN = /\[\[.*?\]\]/gs;

/**
 * Find the [from, to) ranges of every [[...]] span in `text`, so candidates inside
 * existing link syntax (e.g. a task link's embedded title) can be excluded.
 */
function findBracketSpans(text: string): Array<{ from: number; to: number }> {
  const spans: Array<{ from: number; to: number }> = [];
  const regex = new RegExp(BRACKET_SPAN_PATTERN.source, BRACKET_SPAN_PATTERN.flags);
  let match;
  while ((match = regex.exec(text)) !== null) {
    spans.push({ from: match.index, to: match.index + match[0].length });
  }
  return spans;
}

function isInsideAnySpan(
  from: number,
  to: number,
  spans: Array<{ from: number; to: number }>
): boolean {
  return spans.some((span) => from >= span.from && to <= span.to);
}

/**
 * Scan plain text for bare ticket-slug candidates: "PROJECT-xyz" tokens whose project
 * prefix matches one of `knownProjectSlugPrefixes` (case-insensitively) and whose partial
 * id is at least MIN_PARTIAL_ID_LENGTH valid Crockford Base32 characters. Tokens already
 * inside [[...]] bracket syntax are excluded.
 *
 * @param text Plain text to scan (callers are expected to have already excluded code
 *   spans/blocks, @mentions and :emoji: shortcodes before calling this).
 * @param knownProjectSlugPrefixes The caller's known project slug prefixes (any case;
 *   compared case-insensitively).
 */
export function findTicketSlugCandidates(
  text: string,
  knownProjectSlugPrefixes: ReadonlySet<string>
): TicketSlugCandidate[] {
  if (!text || knownProjectSlugPrefixes.size === 0) {
    return [];
  }

  const lowerKnownPrefixes = new Set(
    Array.from(knownProjectSlugPrefixes, (prefix) => prefix.toLowerCase())
  );

  const bracketSpans = findBracketSpans(text);
  const results: TicketSlugCandidate[] = [];
  const regex = new RegExp(CANDIDATE_PATTERN.source, CANDIDATE_PATTERN.flags);
  let match;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const prefix = match[1];
    const partialId = match[2];
    if (!prefix || !partialId || partialId.length < MIN_PARTIAL_ID_LENGTH) {
      continue;
    }

    const lowerPrefix = prefix.toLowerCase();
    if (!lowerKnownPrefixes.has(lowerPrefix)) {
      continue;
    }

    const from = match.index;
    const to = from + raw.length;
    if (isInsideAnySpan(from, to, bracketSpans)) {
      continue;
    }

    results.push({ from, to, raw, projectSlugPrefix: lowerPrefix, partialId });
  }

  return results;
}

/**
 * Turn a resolver's match count for a candidate's partial id into an action: link it
 * automatically when it resolves to exactly one task, leave it alone when it resolves to
 * none, or flag it as ambiguous (caller may then prompt the user, e.g. via the ticket
 * picker) when it resolves to more than one.
 */
export function decideTicketAutolink(matchCount: number): TicketAutolinkDecision {
  if (matchCount <= 0) {
    return 'none';
  }
  if (matchCount === 1) {
    return 'auto-link';
  }
  return 'ambiguous';
}

const BACKTICK = String.fromCharCode(96);
const FENCED_CODE_BLOCK_PATTERN = new RegExp(
  BACKTICK + BACKTICK + BACKTICK + '[\\s\\S]*?' + BACKTICK + BACKTICK + BACKTICK,
  'g'
);
const INLINE_CODE_SPAN_PATTERN = new RegExp(BACKTICK + '[^' + BACKTICK + '\\n]+' + BACKTICK, 'g');

/**
 * Find the [from, to) ranges of raw-markdown code syntax (fenced code blocks and inline
 * code spans) in `text`, so a slug-shaped token inside code isn't mistaken for a ticket
 * reference. Only relevant to callers scanning raw markdown source (e.g. the CLI); callers
 * scanning already-parsed ProseMirror text instead check node type/marks directly.
 */
function findMarkdownCodeSpans(text: string): Array<{ from: number; to: number }> {
  const spans: Array<{ from: number; to: number }> = [];
  for (const pattern of [FENCED_CODE_BLOCK_PATTERN, INLINE_CODE_SPAN_PATTERN]) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let match;
    while ((match = regex.exec(text)) !== null) {
      spans.push({ from: match.index, to: match.index + match[0].length });
    }
  }
  return spans;
}

/** Resolves a candidate's project slug prefix + partial id against real tasks. */
export type TicketSlugResolver = (
  projectSlugPrefix: string,
  partialId: string
) => Promise<SlugResolutionResult> | SlugResolutionResult;

/**
 * Scan raw markdown source for bare ticket-slug candidates and replace every one that
 * resolves to exactly one task with [[T:id|title]] syntax, via formatTaskLinkSyntax.
 * Ambiguous and not-found candidates are left as plain text. Candidates inside fenced
 * code blocks or inline code spans are skipped entirely (never passed to resolveCandidate).
 *
 * Candidates are resolved and replaced from the end of the string backward so that each
 * replacement's offset shift never invalidates an earlier candidate's [from, to) range.
 */
export async function autolinkTicketSlugsInMarkdown(
  text: string,
  knownProjectSlugPrefixes: ReadonlySet<string>,
  resolveCandidate: TicketSlugResolver
): Promise<string> {
  const codeSpans = findMarkdownCodeSpans(text);
  const candidates = findTicketSlugCandidates(text, knownProjectSlugPrefixes).filter(
    (candidate) => !isInsideAnySpan(candidate.from, candidate.to, codeSpans)
  );
  if (candidates.length === 0) {
    return text;
  }

  let result = text;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const candidate = candidates[i];
    if (!candidate) {
      continue;
    }
    const resolution = await resolveCandidate(candidate.projectSlugPrefix, candidate.partialId);
    if (resolution.type === 'exact') {
      const match = resolution.matches[0];
      if (!match) {
        continue;
      }
      const replacement = formatTaskLinkSyntax(match.taskId, match.title);
      result = result.slice(0, candidate.from) + replacement + result.slice(candidate.to);
    }
  }
  return result;
}
