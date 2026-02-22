# CLI Bugs and Task List Fixes

**Overall Progress:** `85%`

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
  - [x] 🟩 Tests pass

## Bug 2: NOTE-2dz - `note show --json` outputs textual `content` instead of `contentJson`

**Root cause**: Server returns both `content` (stringified JSON) and `contentJson` (object). CLI `--json` dumps both, creating redundant output. Also `--json` didn't force `format=json`.

- [x] 🟩 **Step 3: Write failing test for --json content handling**
  - [x] 🟩 Added test in `packages/cli/src/commands/note/__tests__/show.test.ts`
  - [x] 🟩 Verified test fails (RED) - was using `markdown` format instead of `json`

- [x] 🟩 **Step 4: Fix note show --json output**
  - [x] 🟩 In `note/show.ts`: force `format=json` when `--json` is used (like task/show.ts does)
  - [x] 🟩 In `note/show.ts`: strip redundant `content` field when `contentJson` is present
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

## Finalize

- [ ] 🟥 **Step 7: Run CI and update notecove task states**
  - [ ] 🟥 Run CI checks
  - [ ] 🟥 Set NOTE-3qc, NOTE-2dz, NOTE-bva to "Done"
  - [ ] 🟥 Final PLAN.md update

## Design Compliance

- No ADRs are relevant to these changes (pure CLI command/server endpoint bug fixes)
- No storage, CRDT, sync, or IPC changes
- Follows existing CLI command patterns (commander options, API client, server endpoint)

## Deferred Items

None
