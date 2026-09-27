---
status: active
date: 2026-09-26
tags: [cli, json, json-format, fields, api-client, cli-server]
---

# CLI JSON Output Conventions: Self-Documentation and Opt-In Fields

## Decision

Two rules govern any command or endpoint that returns `--json` output:

1. **`--json-format` output and the real response shape must change together, in the same commit.** A command's `--json-format` text (e.g. `NOTE_LIST_FORMAT`, `NOTE_SHOW_FORMAT` in `packages/cli/src/utils/json-format.ts`) is a contract with scripts and agents consuming the CLI. If a PR changes what fields a `--json` response contains, it must update that command's format constant in the same change — never as a follow-up.
2. **Expensive or bulky fields are opt-in via `--fields`, never included by default and never silently faked.** A list-style endpoint's default response contains only cheap, always-loaded fields. A field that requires extra I/O (full note body) or is bulky/internal (a doubly-encoded JSON cache column) is either left out of the default set and offered via `--fields`, or never exposed at all.

## Rationale

This ADR formalizes two bugs fixed in the `note list --json` work (GitHub notecove/notecove#6, #7):

- `note list --json` always returned `contentText: ""`, even for notes with real content — because list queries never loaded it, but the type shape implied it was always present. Silently substituting `''` for missing data is worse than omitting the field: a caller checking `if (note.contentText)` gets a false negative instead of a clear signal that the field wasn't requested.
- `note list --json` and `note show --json` both leaked `headingsJson`, an internal DB cache column holding doubly-JSON-encoded data (a JSON string that itself needs a second `JSON.parse`), with no documentation and no way to opt out. It bloated every response and was actively confusing to consume. `GET /cli/notes/:noteId/headings` already existed as the clean, parsed way to get heading data — the raw cache column had no legitimate caller-facing purpose.

Both bugs trace back to the same root cause: a response builder spreading an entire internal cache row (`{ ...note, ... }` or `SELECT notes.*`) directly into a public API response, instead of explicitly selecting what a caller is allowed to see.

## Implementation Rules

### Self-documentation must move with the shape

When you change what a `--json` response contains:

- Update the corresponding `*_FORMAT` constant in `packages/cli/src/utils/json-format.ts` in the same change.
- If you're unsure whether a format constant already documents the field you're touching, read it before writing code — treat it as a spec to diff against, not an afterthought.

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
