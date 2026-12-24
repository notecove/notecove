---
status: active
date: 2026-09-26
tags: [cli, json, json-format, json-schema, fields, api-client, cli-server]
---

# CLI JSON Output Conventions: Self-Documentation and Opt-In Fields

## Decision

Three rules govern any command or endpoint that returns `--json` output:

1. **`--json-format` output and the real response shape must change together, in the same commit.** A command's `--json-format` text (e.g. `NOTE_LIST_FORMAT`, `NOTE_SHOW_FORMAT` in `packages/cli/src/utils/json-format.ts`) is a contract with scripts and agents consuming the CLI. If a PR changes what fields a `--json` response contains, it must update that command's format constant in the same change — never as a follow-up. For the subset of format constants that are a single self-contained field table (see "automated field cross-check" below), this is also enforced by a test, not just reviewed by eye.
2. **Expensive or bulky fields are opt-in via `--fields`, never included by default and never silently faked.** A list-style endpoint's default response contains only cheap, always-loaded fields. A field that requires extra I/O (full note body) or is bulky/internal (a doubly-encoded JSON cache column) is either left out of the default set and offered via `--fields`, or never exposed at all.
3. **Every `--json` command also supports `--json-schema`, generated from the same zod schema that validates the real output at runtime — never a hand-maintained schema.** `--json-format` (rule 1) is prose, written by a human, and can drift from reality the same way any comment can. `--json-schema` cannot drift: the command prints `z.toJSONSchema(TheSameSchema)`, and before printing real `--json` output the command parses it through `TheSameSchema` first (via `printJson()`), throwing if the real response doesn't match. This closed the gap that let the same class of bug recur three times (GitHub notecove/notecove#4, #9, #11) even after rule 1 was adopted — a correct-looking format string is still just a human's claim about the code, not a check on it.

## Rationale

This ADR formalizes two bugs fixed in the `note list --json` work (GitHub notecove/notecove#6, #7):

- `note list --json` always returned `contentText: ""`, even for notes with real content — because list queries never loaded it, but the type shape implied it was always present. Silently substituting `''` for missing data is worse than omitting the field: a caller checking `if (note.contentText)` gets a false negative instead of a clear signal that the field wasn't requested.
- `note list --json` and `note show --json` both leaked `headingsJson`, an internal DB cache column holding doubly-JSON-encoded data (a JSON string that itself needs a second `JSON.parse`), with no documentation and no way to opt out. It bloated every response and was actively confusing to consume. `GET /cli/notes/:noteId/headings` already existed as the clean, parsed way to get heading data — the raw cache column had no legitimate caller-facing purpose.

Both bugs trace back to the same root cause: a response builder spreading an entire internal cache row (`{ ...note, ... }` or `SELECT notes.*`) directly into a public API response, instead of explicitly selecting what a caller is allowed to see.

Rule 3 (GitHub notecove/notecove#123) exists because rule 1 alone kept failing in practice: nothing stopped a `--json-format` string from going stale the moment the real response shape changed elsewhere, and this had already happened three separate times (#4, #9, #11) despite rule 1 being documented policy throughout. A schema that is also the runtime contract — not just a generated doc — turns a drifted format string into a thrown error during development/testing, instead of a silent lie a caller discovers much later.

## Implementation Rules

### Self-documentation must move with the shape

When you change what a `--json` response contains:

- Update the corresponding `*_FORMAT` constant in `packages/cli/src/utils/json-format.ts` in the same change.
- If you're unsure whether a format constant already documents the field you're touching, read it before writing code — treat it as a spec to diff against, not an afterthought.

### `--json-format` drift is backstopped by an automated field cross-check

`--json-format`'s prose is still hand-maintained — it documents things a bare JSON Schema can't (enum meanings, pagination notes, which field to use for which purpose) — but `packages/cli/src/utils/__tests__/json-format-schema-coverage.test.ts` closes the actual historical failure mode (#4, #9, #11: a correct-looking format string that quietly stopped matching the code) for the subset of format constants where it's cheap to check automatically:

- For each in-scope `*_FORMAT` constant, the test extracts every field name from its field-table rows (regex over 2+-space-indented `name<spaces>type` lines, truncated before any trailing `Note(s):`/`KanbanColumnFilter (`/`ColumnSort (` section that documents the _parsed_ shape of a JSON-encoded string field rather than a real schema field) and asserts each one exists somewhere in the real schema's `toJsonSchema()` property tree, walked recursively (`properties`, `items.properties`, `anyOf`/`oneOf`/`allOf`) so nested types (e.g. `Board`/`Column` inlined into `PROJECT_SHOW_FORMAT`) are covered too.
- This is intentionally one-directional (documented field → must exist in the schema somewhere), not a structural/completeness diff: it's a loosely-scoped, low-false-positive check, not a guarantee the two are byte-for-byte equivalent.
- **In scope** (14 constants): `TASK_LIST_FORMAT`, `NOTE_LIST_FORMAT`, `NOTE_HEADINGS_FORMAT`, `FOLDER_LIST_FORMAT`, `SD_LIST_FORMAT`, `PROJECT_LIST_FORMAT`, `TASK_INBOUND_LINKS_FORMAT`, `NOTE_CREATE_FORMAT`, `NOTE_SHOW_FORMAT`, `PROJECT_SHOW_FORMAT`, `BOARD_LIST_FORMAT`, `BOARD_SHOW_FORMAT`, `PROJECT_CHANGE_FORMAT`, `AGENT_INSTRUCTIONS_FORMAT` — each is a single, self-contained "Returns: X[]"/"Returns: {...}" field table mapped to one real schema from `@notecove/shared/schemas`.
- **Deliberately out of scope** (7 constants), still reviewed by hand per rule 1 only: `TASK_SHOW_FORMAT` and `TASK_CREATE_FORMAT` (delta references — "all TaskSummary fields..., plus:"/"same fields as task list..."), `TASK_CHANGE_FORMAT` (CLI usage manual mixed with batch-input documentation), `SEARCH_FORMAT` (multi-shape prose describing more than one response shape inline), `BOARD_CREATE_FORMAT`, `BOARD_DUPLICATE_FORMAT`, `BOARD_CHANGE_FORMAT` (CLI usage manuals documenting flags, not response shapes).
- When adding a new `*_FORMAT` constant: if it's a single self-contained field table for one real schema, add it to the test's `IN_SCOPE_FORMATS` map. If it's a delta reference, usage manual, or multi-shape doc like the 7 above, leave it out and rely on rule 1's human review — don't force-fit it into the extractor.

### `--json-schema` is generated from, and enforced by, a zod schema

- Response schemas live in `packages/shared/src/schemas/` (e.g. `task-summary.ts`), as **strict** zod object schemas (`z.strictObject(...)` / `.strict()`) — never the permissive default, which silently strips unrecognized keys instead of throwing. A strict schema turns a future raw-row-spread regression (the exact class of bug rule 2 exists to prevent) into a thrown validation error, because an internal field that leaks into the response shows up as an "unrecognized key" the schema doesn't declare.
- `packages/shared/src/schemas/json-schema-utils.ts` exports `toJsonSchema()`, a thin wrapper over zod v4's built-in `z.toJSONSchema()` (draft 2020-12). This is the only place that turns a schema into a JSON Schema document — commands never hand-build one.
- `packages/cli/src/utils/json-schema-runtime.ts` exports two helpers every `--json`-emitting command uses instead of raw `JSON.stringify`/`console.log`:
  - `printJson(schema, data)` — parses `data` through `schema` and prints the parsed result; throws if `data` doesn't match (including on an extra undeclared key).
  - `printJsonSchema(schema)` — prints `toJsonSchema(schema)`.
- `packages/cli/src/utils/json-schema-option.ts` exports `jsonSchemaOption(command)`, which adds the `--json-schema` flag to a commander `Command`, parallel to the existing `--json-format` flag. A command wires it up the same way it wires `--json-format`:
  ```typescript
  if (options.jsonSchema) {
    printJsonSchema(TaskListResponseSchema);
    return;
  }
  // ...
  if (options.json) {
    printJson(TaskListResponseSchema, tasks);
    return;
  }
  ```
- The reference implementation is `task list` (`packages/cli/src/commands/task/list.ts` + `packages/shared/src/schemas/task-summary.ts`).

### Default fields vs. opt-in fields

For any list-style command:

- Define an explicit **default field set** — the fields returned when no selection is given. This set must exclude anything that requires extra I/O per row (e.g. full note body) or is an internal cache artifact never meant for API consumers (e.g. `headingsJson`).
- Define an explicit **allowed optional field set** for anything a caller can opt into via `--fields <comma,separated,list>`.
- A field that should never be exposed (like `headingsJson`) is not part of either set — requesting it by name must return a clear error (HTTP 400, naming the invalid field and the allowed set), not be silently ignored or silently included.
- Never build the default response by spreading a full internal row type. Build it by explicitly projecting the allowed fields, so adding a new internal column can never leak it into API output by accident.

### Reference Implementation

The `note list` fix is the canonical example, in `packages/desktop/src/main/cli-server/note-list-fields.ts`:

```typescript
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

export const NOTE_LIST_OPTIONAL_FIELDS: readonly string[] = ['contentText'];
// headingsJson is deliberately absent from both sets — it is never selectable.

export function resolveNoteListFields(fieldsParam?: string): ResolveNoteListFieldsResult {
  // undefined -> default fields; otherwise validate against DEFAULT ∪ OPTIONAL,
  // returning a helpful error naming the invalid field(s) and the allowed set.
}

export function projectNoteFields(
  note: NoteCache,
  fields: readonly string[]
): Record<string, unknown> {
  // Builds a plain object containing only the requested keys — never a full-row spread.
}
```

`GET /cli/notes` parses `?fields=`, validates it (400 on an unknown or disallowed field name), computes whether the expensive `contentText` column needs to be loaded at all, and projects the final response through `projectNoteFields`. The repository layer (`NoteRepository.getActiveNotes`/`getNotesByFolder`/etc.) takes an `includeContentText` option so the expensive column is only ever selected from SQLite when actually requested — the opt-in isn't just a response-shape filter over data that was loaded anyway.

## Related Documents

- `integration/cli-ipc-architecture.md` — overall CLI server architecture
- `integration/ipc-protocol.md` — Electron IPC protocol (a different transport; this ADR is about the CLI's HTTP/JSON surface)
