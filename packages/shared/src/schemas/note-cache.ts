/**
 * NoteCache schema family — the CLI --json shape for the note commands
 * (create/list/delete/edit/pin/unpin/show).
 *
 * NoteCacheSchema mirrors NoteRepository.mapNoteRow()'s real output
 * (packages/desktop/src/main/database/note-repository.ts) field-for-field;
 * it is the response shape returned by POST /cli/notes and PATCH
 * /cli/notes/:noteId (create/edit/pin/unpin, including the cross-SD-move
 * branch). attachmentText is deliberately omitted: mapNoteRow() never
 * populates it despite it being declared optional on the NoteCache
 * interface.
 */
import { z } from 'zod';
import type { NoteCache } from '../database/schema.js';

export const NoteCacheSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  sdId: z.string(),
  folderId: z.string().nullable(),
  created: z.number(),
  modified: z.number(),
  deleted: z.boolean(),
  pinned: z.boolean(),
  contentPreview: z.string(),
  contentText: z.string(),
  listPosition: z.string().nullable(),
  folderListPosition: z.string().nullable(),
  headingsJson: z.string().nullable(),
});

export type NoteCacheShape = z.infer<typeof NoteCacheSchema>;

/**
 * `note show --json` response shape: the GET /cli/notes/:noteId endpoint
 * strips headingsJson and adds content/contentJson/historicalAt instead.
 * `note delete --json` reuses this same endpoint to fetch the note before
 * deleting, so it shares this shape rather than the plain NoteCacheSchema.
 */
export const NoteShowResponseSchema = NoteCacheSchema.omit({ headingsJson: true }).extend({
  content: z.string().optional(),
  contentJson: z.unknown().optional(),
  historicalAt: z.number().optional(),
});

export type NoteShowResponse = z.infer<typeof NoteShowResponseSchema>;

/**
 * `note list` field selection. Single-sourced here so the CLI (schema
 * generation/validation) and desktop (the GET /cli/notes producer, via
 * packages/desktop/src/main/cli-server/note-list-fields.ts) can't drift
 * apart on which field names are valid or which are returned by default.
 *
 * Deliberately excludes contentText (full note content — use `note show` to
 * load it) and headingsJson (an internal, doubly-JSON-encoded DB cache
 * column — use `note show {id}/headings` instead) from the default set.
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

/** Fields selectable via `--fields`/`?fields=` in addition to the defaults. */
export const NOTE_LIST_OPTIONAL_FIELDS: readonly string[] = ['contentText'];

export const NOTE_LIST_ALLOWED_FIELDS: ReadonlySet<string> = new Set([
  ...NOTE_LIST_DEFAULT_FIELDS,
  ...NOTE_LIST_OPTIONAL_FIELDS,
]);

const NOTE_LIST_FIELD_SCHEMAS: Record<string, z.ZodTypeAny> = {
  id: NoteCacheSchema.shape.id,
  title: NoteCacheSchema.shape.title,
  sdId: NoteCacheSchema.shape.sdId,
  folderId: NoteCacheSchema.shape.folderId,
  created: NoteCacheSchema.shape.created,
  modified: NoteCacheSchema.shape.modified,
  deleted: NoteCacheSchema.shape.deleted,
  pinned: NoteCacheSchema.shape.pinned,
  contentPreview: NoteCacheSchema.shape.contentPreview,
  listPosition: NoteCacheSchema.shape.listPosition,
  folderListPosition: NoteCacheSchema.shape.folderListPosition,
  contentText: NoteCacheSchema.shape.contentText,
};

/** Builds a strict object schema scoped to exactly the given field names. */
export function buildNoteListItemSchema(fields: readonly string[]): z.ZodTypeAny {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of fields) {
    const fieldSchema = NOTE_LIST_FIELD_SCHEMAS[field];
    if (fieldSchema) {
      shape[field] = fieldSchema;
    }
  }
  return z.strictObject(shape);
}

/**
 * `note list --json` prints a bare array (not `{ notes: [...] }` — that
 * wrapper is only the client-fetch return shape, stripped before printing).
 */
export function buildNoteListResponseSchema(fields: readonly string[]): z.ZodTypeAny {
  return z.array(buildNoteListItemSchema(fields));
}

/** `note list --json-schema` with no `--fields` override: the default field set. */
export const NoteListResponseSchema = buildNoteListResponseSchema(NOTE_LIST_DEFAULT_FIELDS);

export interface ResolveNoteListFieldsResult {
  fields?: string[];
  error?: string;
}

/**
 * Parses and validates a `fields` param value (comma-separated field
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

/**
 * Projects a NoteCache down to only the requested fields.
 *
 * Accepts the database `NoteCache` type (not `NoteCacheShape`): its
 * `listPosition`/`folderListPosition`/`headingsJson` fields are declared
 * optional there, even though `mapNoteRow()` always populates them as
 * `string | null` at runtime — this is the real type flowing in from
 * `NoteRepository`.
 */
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
