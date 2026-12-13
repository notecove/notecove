/**
 * `fields` query-param support for GET /cli/notes. The field lists and
 * resolution logic are single-sourced in @notecove/shared/schemas (shared
 * with the CLI's --json/--json-schema validation for `note list`), so they
 * can't drift apart on which field names are valid or which are returned
 * by default.
 */
export {
  resolveNoteListFields,
  projectNoteFields,
  type ResolveNoteListFieldsResult,
} from '@notecove/shared/schemas';
