# Questions - CLI Bugs and Task List Fixes

## Relevant Design Documents

- `ADR/testing/README.md` - Testing strategies (unit tests for CLI commands)
- No storage/CRDT/sync/IPC relevance - these are pure CLI command/server endpoint fixes

## Bug Analysis

### NOTE-3qc: `task list --project CLAU` shows all projects

**Root cause identified**: In `cli-server.ts` lines 826-832, when `projectSlugPrefix` is provided but doesn't match any project, `projectId` stays `undefined` and the filter at line 837 (`if (projectId !== undefined)`) never sets `filter.projectId`. This means ALL tasks (filtered only by authorization) are returned.

**Fix**: When a project slug is provided but not found, the server should return a 404 error rather than silently returning all tasks.

### NOTE-2dz: `note show --json` outputs textual content instead of contentJson

**Root cause identified**: In `cli-server.ts` lines 1676-1679, when `format=json`, the server returns BOTH `content` (stringified JSON) and `contentJson` (the actual object). When the user runs `notecove note show <id> --json`, both fields appear in the output. The `content` field contains a stringified duplicate of `contentJson`, which is confusing and redundant.

**Fix**: When `--json` output is requested and `contentJson` is present, strip the redundant `content` field from the output in the CLI client (note/show.ts). The server should continue returning both for backward compatibility with non-`--json` display (where `content` is used for the textual display in `format=json` mode).

### NOTE-bva: Add `--parent` flag to `task list` command

**Analysis**: The server-side `TaskFilter` already supports `parentTaskId` (task-repository.ts line 79). The server endpoint at `GET /cli/tasks` just needs to accept a `parentTaskId` query parameter. The CLI client needs `--parent <slug>` option, API client needs the parameter, and the types need updating.

## Questions for User

No questions - all three bugs have clear root causes and straightforward fixes.

## Verification Strategy

| Strategy   | Tests                                                              | Status   |
| ---------- | ------------------------------------------------------------------ | -------- |
| Unit Tests | CLI `task list` command tests (new - no test file exists yet)      | 🟥 To Do |
| Unit Tests | CLI `note show` command test for `--json` + `contentJson` behavior | 🟥 To Do |
| Unit Tests | Server-side task list endpoint: project not found returns error    | 🟥 To Do |
| Unit Tests | Server-side task list endpoint: parentTaskId filter                | 🟥 To Do |

**Testing approach**: CLI command tests follow the pattern in `packages/cli/src/commands/note/__tests__/show.test.ts` - mocking the API client and testing command behavior. Server-side tests would need integration test setup similar to existing tests in `packages/desktop/src/main/cli-server/__tests__/`.

Given the server-side integration tests are heavier, I'll focus on:

1. CLI-side unit tests for all three bugs (matching existing patterns)
2. Targeted server-side fix that's testable via the existing scoping test patterns

## Website Documentation Check

These are bug fixes and a minor feature addition to the CLI. No website documentation updates needed.
