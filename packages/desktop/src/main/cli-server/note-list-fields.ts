import type { NoteCache } from '@notecove/shared';

/**
 * Fields returned by GET /cli/notes when no `fields` query param is given.
 * Deliberately excludes contentText (full note content — use GET
 * /cli/notes/:noteId to load it) and headingsJson (an internal, doubly-JSON-
 * encoded DB cache column — use GET /cli/notes/:noteId/headings instead).
 */
export const NOTE_LIST_DEFAULT_FIELDS: readonly string[] = [
  'id',
  'title',
  'sdId',
  'folderId',
  'created',
  'modified',
  'deleted',
  'pinned',
  'contentPreview',
  'listPosition',
  'folderListPosition',
];

/** Fields selectable via `?fields=` in addition to the defaults. */
export const NOTE_LIST_OPTIONAL_FIELDS: readonly string[] = ['contentText'];

const NOTE_LIST_ALLOWED_FIELDS: ReadonlySet<string> = new Set([
  ...NOTE_LIST_DEFAULT_FIELDS,
  ...NOTE_LIST_OPTIONAL_FIELDS,
]);

export interface ResolveNoteListFieldsResult {
  fields?: string[];
  error?: string;
}

/**
 * Parses and validates a `fields` query-param value (comma-separated field
 * names). Returns the default field set when `fieldsParam` is undefined, or
 * an error naming the invalid field(s) and the allowed set.
 */
export function resolveNoteListFields(fieldsParam?: string): ResolveNoteListFieldsResult {
  if (fieldsParam === undefined) {
    return { fields: [...NOTE_LIST_DEFAULT_FIELDS] };
  }

  const requested = fieldsParam
    .split(',')
    .map((f) => f.trim())
    .filter((f) => f.length > 0);

  const invalid = requested.filter((f) => !NOTE_LIST_ALLOWED_FIELDS.has(f));
  if (invalid.length > 0) {
    const allowed = [...NOTE_LIST_ALLOWED_FIELDS].join(', ');
    return {
      error: `Unknown field(s): ${invalid.join(', ')}. Valid fields are: ${allowed}`,
    };
  }

  return { fields: requested };
}

/** Projects a NoteCache down to only the requested fields. */
export function projectNoteFields(
  note: NoteCache,
  fields: readonly string[]
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    result[field] = (note as unknown as Record<string, unknown>)[field];
  }
  return result;
}
