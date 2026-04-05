# Questions — CLI Endpoint Sync Coverage

## What I Found

### Current state of cross-machine CLI tests

There is one existing cross-machine CLI test: `e2e/cli-task-sync.spec.ts`. It tests CLI task mutations (PATCH state, DELETE) via HTTP-over-Unix-socket between two shared-SD instances. **This is only for tasks.**

For folders:

- `e2e/folder-sync.spec.ts` tests folder move/rename/delete, but **via IPC** (`electronAPI.folder.move()`), not via the CLI HTTP endpoint `POST /cli/folders/:id/move`
- `cli-server/__tests__/folder-endpoints-integration.test.ts` has unit tests for create/rename/delete but **no test for `POST /cli/folders/:id/move`**

### Folder move endpoint: probably correct, but unverified

Looking at the `POST /cli/folders/:id/move` implementation (cli-server.ts:6180), it calls `folderTree.updateFolder()` which IS the CRDT object — so it's likely correct. But there's no unit test verifying CRDT was written, and no cross-machine test. The user's suspicion is warranted: we have no mechanical evidence this is correct.

### March 2026 audit items

The `ADR/storage/object-creation-lifecycle.md` lists a March 2026 audit with these CRITICAL CLI items:

- #4: CLI Projects: ALL ops SQL-only, no CRDT → status "Fixing"
- #5: CLI Task soft delete: SQL-only → status "Fixing"
- #6: CLI Note soft delete: SQL-only → status "Fixing"
- #7: CLI Task field updates (except title): SQL-only → status "Fixing"

I don't know which of these are fully fixed. This needs to be checked before writing cross-machine tests (tests would fail if underlying implementation is still broken).

### Existing mechanical enforcement gap

`tools/check-entity-sync-coverage.js` enforces that every _entity type_ has sync test files. But there's nothing enforcing that every _mutating CLI endpoint_ has a cross-machine test. These are different levels of coverage.

### Full list of mutating CLI endpoints (47 total)

**CRDT-backed (must sync):**

- `POST /cli/notes` — create note
- `PATCH /cli/notes/:noteId` — update note metadata
- `DELETE /cli/notes/:noteId` — soft delete note
- `POST /cli/notes/:noteId/history/duplicate` — duplicate from history
- `POST /cli/notes/:noteId/history/restore` — restore from history
- `POST /cli/notes/:noteId/history/tags` — create history tag
- `DELETE /cli/notes/:noteId/history/tags/:tagId` — delete history tag
- `POST /cli/notes/:noteId/comments` — create comment thread
- `PATCH /cli/notes/:noteId/comments/:threadId` — mark comment resolved
- `POST /cli/notes/:noteId/comments/:threadId/replies` — reply to comment
- `POST /cli/notes/:noteId/attachments` — upload attachment
- `POST /cli/tasks` — create task
- `PATCH /cli/tasks/:taskId` — update task
- `DELETE /cli/tasks/:taskId` — soft delete task
- `PUT /cli/tasks/:taskId/content` — update task content
- `POST /cli/tasks/:taskId/move-to-project` — move task to project
- `POST /cli/tasks/:taskId/blockers` — add blocker
- `DELETE /cli/tasks/:taskId/blockers/:blockerId` — remove blocker
- `POST /cli/tasks/:taskId/discovered-from` — add discovered-from
- `POST /cli/tasks/:taskId/comments` — create comment thread
- `POST /cli/tasks/:taskId/comments/:threadId/replies` — reply to comment
- `POST /cli/tasks/:taskId/attachments` — upload attachment
- `POST /cli/tasks/:taskId/history/tags` — create history tag
- `DELETE /cli/tasks/:taskId/history/tags/:tagId` — delete history tag
- `POST /cli/folders` — create folder
- `PATCH /cli/folders/:id` — rename folder
- `DELETE /cli/folders/:id` — delete folder
- `POST /cli/folders/:id/move` — move folder
- `POST /cli/projects` — create project
- `DELETE /cli/projects/:slugPrefix` — delete/archive project
- `POST /cli/projects/:slugPrefix/restore` — restore project

**NOT sync-relevant (no CRDT data, infra/utility):**

- `POST /cli/auth` — auth token setup
- `POST /cli/open` — opens UI, no data mutation
- `POST /instance/open-file` — opens file in UI
- `POST /cli/tools/reindex-indexes` — utility
- `POST /cli/storage-dirs` — creates SD (local infra, not content sync)
- `PATCH /cli/storage-dirs/:sdId` — rename SD (local infra)
- `DELETE /cli/storage-dirs/:sdId` — delete SD (local infra)

---

## Questions

### Q1: Projects — fix first or test-first?

The March 2026 audit says CLI project operations are "SQL-only" (no CRDT). Status was "Fixing". Are these now fixed? If not, do you want:

- (a) Fix them first (TDD: write cross-machine test → fix implementation → test passes)
- (b) Skip CLI project cross-machine tests for now (explicit deferral)

If (a), the project test would need the implementation fix as part of this work.

### Q2: Which audit items are still broken?

Items #5, #6, #7 (task soft delete, note soft delete, task field updates) were SQL-only in March 2026. Are these fixed now, or do we need to fix them as part of this work? This affects whether we're writing tests-that-pass or tests-that-reveal-bugs.

### Q3: Scope for cross-machine tests — all or triage?

You said "all mutating endpoints." I count 31 CRDT-backed endpoints across notes, tasks, folders, and projects. Some are niche (history tags, discovered-from, attachments). Should I:

- (a) Cover all 31 with cross-machine tests
- (b) Cover the core mutations (create/update/delete/move) for each entity type and defer edge cases (history tags, discovered-from, attachments)
- (c) Your call — just tell me which to exclude

### Q4: What does "cross-machine test" mean for attachments?

Attachments are binary files uploaded to the SD. Do cross-machine tests for `POST /cli/notes/:noteId/attachments` mean: upload on machine A, verify the attachment file appears (or is synced) on machine B? Or is the cross-machine concern just about the note metadata change (not the binary)?

### Q5: ADR — new file or update existing?

For the mechanical enforcement ADR, options:

- (a) New ADR: `ADR/testing/cli-endpoint-sync-coverage.md` — documents the requirement that every mutating CLI endpoint has a cross-machine test and the CI script that enforces it
- (b) Update `ADR/integration/ipc-protocol.md` — add a section on required cross-machine test coverage for CLI mutations
- (c) Update the existing ADR/testing/sync-test-guardrails.md to extend its scope to CLI endpoints

### Q6: Mechanical enforcement mechanism

The existing `check-entity-sync-coverage.js` reads an entity registry and checks test files exist. For CLI endpoints, options:

- (a) New registry: add a `cliMutationEndpoints` array to `entity-registry.ts` (or new file) listing each endpoint with its expected cross-machine test file. A CI script checks these files exist.
- (b) Convention-based: require that `e2e/cli-{entity}-sync.spec.ts` contains a test for every endpoint in the server that matches `{entity}` (grep-based CI check)
- (c) Annotation in `cli-server.ts`: a comment/decorator above each mutating endpoint that names the cross-machine test. CI script greps for unannotated mutations.

Option (a) is cleanest — mirrors the existing pattern. Option (c) is closest to the source. What's your preference?

### Q7: Comments — sync via CRDT or SQL-only?

The March 2026 audit lists "Desktop: Comments: SQL-only (iOS uses CRDT) — MEDIUM — Deferred". Are CLI comment endpoints (`POST /cli/notes/:noteId/comments`, etc.) expected to sync cross-machine? Or are they also deferred?

---

## Relevant Design Documents

- `ADR/integration/ipc-protocol.md` — CLI mutation tenet (CRDT before SQL), affected endpoints table
- `ADR/storage/object-creation-lifecycle.md` — write sequence invariant and March 2026 audit
- `ADR/testing/sync-test-guardrails.md` — entity type sync coverage enforcement pattern
- `ADR/testing/multi-instance.md` — two-instance test pattern
- `ADR/testing/sloppy-sync.md` — FileSyncSimulator usage
- `ADR/testing/crdt-inspection.md` — verifying CRDT state directly

---

## Verification Strategy

This feature IS about sync/CRDT operations, and IS about cross-machine scenarios. Applicable strategies:

- **multi-instance testing** (`ADR/testing/multi-instance.md`): two Electron instances share SD, CLI HTTP to instance 1's socket, verify state on instance 2
- **sloppy-sync** (`ADR/testing/sloppy-sync.md`): optional extension for unreliable cloud conditions — may be deferred to keep scope manageable
- **crdt-inspection** (`ADR/testing/crdt-inspection.md`): unit-level verification that CRDT was written, not just SQL
- **CI script enforcement**: analogous to `check-entity-sync-coverage.js`

Primary strategy: multi-instance (cross-machine). CRDT inspection can be added at unit test level for endpoints that lack it.
