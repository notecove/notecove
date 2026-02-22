# CLI Bugs and Task List Fixes

**Overall Progress:** `100%` (all implemented features done; CI + commit pending)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Bug 1: NOTE-3qc - `task list --project CLAU` shows all projects

**Root cause**: Server doesn't error when project slug not found; silently returns unfiltered results.

- [x] 🟩 **Step 1: Write failing test for project-not-found behavior**
  - [x] 🟩 Added test in `packages/cli/src/commands/task/__tests__/list.test.ts` (new file)
  - [x] 🟩 Verified test behavior (passes since it tests CLI error handling path)

- [x] 🟩 **Step 2: Fix server-side project filtering**
  - [x] 🟩 In `cli-server.ts` GET `/cli/tasks`: return 404 when project slug not found
  - [x] 🟩 Also fixed same bug in `/cli/tasks/search` and `/cli/tasks/ready` endpoints
  - [x] 🟩 Also fixed case-insensitive slug comparison (`.toLowerCase()` on both sides)
  - [x] 🟩 Tests pass

## Bug 2: NOTE-2dz - `note show --json` outputs textual `content` instead of `contentJson`

**Root cause**: Server returns both `content` (stringified JSON) and `contentJson` (object). CLI `--json` dumps both, creating redundant output. Also `--json` didn't force `format=json`.

- [x] 🟩 **Step 3: Write failing test for --json content handling**
  - [x] 🟩 Added test in `packages/cli/src/commands/note/__tests__/show.test.ts`
  - [x] 🟩 Verified test fails (RED) - was using `markdown` format instead of `json`

- [x] 🟩 **Step 4: Fix note show --json output**
  - [x] 🟩 In `note/show.ts`: force `format=json` when `--json` is used (like task/show.ts does)
  - [x] 🟩 In `note/show.ts`: strip redundant `content` field when `contentJson` is present
  - [x] 🟩 Server changed to use `doc.toJSON()` for full Y.doc serialization (metadata, comments, content)
  - [x] 🟩 Tests pass (GREEN)

## Bug 3: NOTE-bva - Add `--parent` flag to `task list` command

**Scope**: Full stack: CLI option → slug resolution → API client → server endpoint → TaskFilter.

- [x] 🟩 **Step 5: Write failing tests for --parent flag**
  - [x] 🟩 Added test verifying slug resolution and parentTaskId passthrough
  - [x] 🟩 Verified test fails (RED) - `unknown option '--parent'`

- [x] 🟩 **Step 6: Implement --parent flag**
  - [x] 🟩 Added `parent?: string` to `ListTaskOptions` in `types.ts`
  - [x] 🟩 Added `parentTaskId?: string` to `listTasks` filter in `api-client.ts`
  - [x] 🟩 Added `.option('--parent <slug>', ...)` to `list.ts`
  - [x] 🟩 Slug resolved via `resolveSlugOrExit` before passing to API
  - [x] 🟩 Added `parentTaskId` to Querystring type and filter in `cli-server.ts`
  - [x] 🟩 Tests pass (GREEN)

## Feature: NOTE-38d - Comments in task show --json

- [x] 🟩 **Step 7**: `task/show.ts` now always fetches and includes comments in `--json` output
- [x] 🟩 Also strips redundant `description` when `contentJson` is present

## Feature: NOTE-25y - Pin/unpin note commands

- [x] 🟩 **Step 8**: Added `note pin <id>` and `note unpin <id>` commands (`pin.ts`)
- [x] 🟩 Added `pinned?: boolean` to `updateNote` in api-client
- [x] 🟩 Server PATCH `/cli/notes/:noteId` accepts `pinned` field, updates DB + CRDT metadata
- [x] 🟩 **Bug fix**: CLI server now broadcasts `note:pinned` event (not generic `note:updated`) so renderer note list updates in real-time

## Feature: NOTE-3rz - Open folder command

- [x] 🟩 **Step 9**: Added `folder open <id>` command (`folder/open.ts`)
- [x] 🟩 Server POST `/cli/open` accepts `folderId`, verifies folder exists, creates new window
- [x] 🟩 `window-manager.ts`: Added `folderId` to `CreateWindowOptions` and URL params
- [x] 🟩 **Bug fix**: `App.tsx` race condition - async `loadSelectedFolder` was overwriting URL param `folderId`. Added `folderFromUrlParam` ref to prevent overwrite.

## Feature: NOTE-1zj - Task tree view

- [x] 🟩 **Step 10**: Added `task tree <slug>` command (`tree.ts`)
- [x] 🟩 Recursive fetch with configurable `--depth` (default 5)
- [x] 🟩 Unicode box-drawing tree rendering (├──, └──, │)
- [x] 🟩 Shows state color dot, priority bars, slug, title, child count hint
- [x] 🟩 `--json` outputs full tree as JSON

## Broadcast fix for CLI note updates

- [x] 🟩 CLI server PATCH `/cli/notes/:noteId` now broadcasts specific events matching what the renderer listens for:
  - `note:pinned` for pin changes (was generic `note:updated`)
  - `note:moved` for folder changes
  - `note:title-updated` for title changes
  - `note:updated` only for content changes

## Finalize

- [ ] 🟥 **Run CI and commit**
  - [ ] 🟥 Run CI checks
  - [ ] 🟥 Final commit

## Design Compliance

- No ADRs relevant (CLI commands, server endpoints, minor renderer fixes)
- Follows existing CLI command patterns (commander options, API client, server endpoint)
- Broadcast events match existing IPC handler patterns (`note-edit-handlers.ts`)

## Deferred Items

None
