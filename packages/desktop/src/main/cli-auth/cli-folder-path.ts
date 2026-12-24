/**
 * Folder path parsing for CLI init --folder option.
 *
 * Accepts three formats:
 * - Crockford base32 ID (26 chars): passed through as-is
 * - Bare path: "foo/bar" - folder path segments, searched across authorized SDs
 * - SD-prefixed path: "/sdname/foo/bar" - leading / means first segment is SD name
 *
 * Backslash escapes literal "/" in names: "my\/folder" → name "my/folder"
 */

import { isValidBase32Id } from '@notecove/shared';

export type ParsedFolderRef =
  | { kind: 'id'; id: string }
  | { kind: 'path'; sdName?: string; segments: string[] }
  | { kind: 'error'; message: string };

/**
 * Split a string on unescaped "/" characters.
 * Backslash-escaped slashes (\/) are treated as literal "/" in the segment.
 */
function splitOnUnescapedSlash(input: string): string[] {
  const segments: string[] = [];
  let current = '';

  for (let i = 0; i < input.length; i++) {
    if (input[i] === '\\' && i + 1 < input.length && input[i + 1] === '/') {
      // Escaped slash: add literal "/" to current segment
      current += '/';
      i++; // skip the next "/"
    } else if (input[i] === '/') {
      // Unescaped slash: segment boundary
      segments.push(current);
      current = '';
    } else {
      current += input[i];
    }
  }

  // Push final segment
  segments.push(current);

  return segments;
}

/**
 * Parse a --folder value into a structured reference.
 */
export function parseFolderRef(value: string): ParsedFolderRef {
  if (!value) {
    return { kind: 'error', message: 'Empty folder reference' };
  }

  // Check if it's a base32 ID
  if (isValidBase32Id(value)) {
    return { kind: 'id', id: value };
  }

  // Check for SD-prefixed path (leading /)
  if (value.startsWith('/')) {
    const withoutLeading = value.substring(1);
    if (!withoutLeading) {
      return { kind: 'error', message: 'Empty SD-prefixed path' };
    }

    const allSegments = splitOnUnescapedSlash(withoutLeading).filter((s) => s.length > 0);
    if (allSegments.length < 2) {
      return {
        kind: 'error',
        message: 'SD-prefixed path must include at least one folder: /sdname/folder',
      };
    }

    const [sdName, ...segments] = allSegments;
    return { kind: 'path', sdName: sdName!, segments };
  }

  // Bare path
  const segments = splitOnUnescapedSlash(value).filter((s) => s.length > 0);
  if (segments.length === 0) {
    return { kind: 'error', message: 'Empty folder path' };
  }

  return { kind: 'path', segments };
}
