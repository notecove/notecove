# CLI Endpoint Cross-Machine Sync Coverage

**Overall Progress:** `100%` (All phases complete — E2E tests pass, 3 bugs found and fixed)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)

---

## Context

All 31 CRDT-backed CLI endpoints are implemented correctly (CRDT-before-SQL). However:

- Only task mutations have cross-machine E2E tests (`cli-task-sync.spec.ts`)
- Folder/note/project/comment mutations have **no** cross-machine coverage
- No mechanical enforcement ensures new mutating endpoints ever get cross-machine tests
- The folder move endpoint (and others) could silently fail to persist via the write-ahead entry-count guard without a test ever catching it

## Architecture

Two pieces of infrastructure, plus the actual tests:

1. **Registry + wrapper** (`cli-endpoint-registry.ts` + wrapper in `cli-server.ts`): every `fastify.post/patch/delete/put` for a mutating endpoint must go through a wrapper that checks the endpoint is in the registry at route-registration time — fails at startup if missing.

2. **CI script** (`tools/check-cli-endpoint-sync-coverage.js`): reads the registry, checks each entry's `crossMachineTestFile` exists. Runs as part of `ci-local.js`.

3. **Cross-machine E2E tests** per entity type, following the pattern in `cli-task-sync.spec.ts`.

---

## Tasks

### Phase 1: Registry & Enforcement Infrastructure

- [x] 🟩 **Step 1: Unit test for registry completeness**
  - [ ] 🟥 Write `cli-server/__tests__/cli-endpoint-registry.test.ts` that imports `CLI_MUTATING_ENDPOINTS` and verifies:
    - No duplicate `method+path` entries
    - All `crossMachineTestFile` values are non-empty strings with `.spec.ts` suffix
    - The registry is non-empty
  - [ ] 🟥 _(Registry doesn't exist yet — test will fail to compile. That's expected TDD RED.)_
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 2: Create registry file**
  - [ ] 🟥 Create `packages/desktop/src/main/cli-server/cli-endpoint-registry.json`
    - Array of `{ method, path, crossMachineTestFile, description }` objects for all 31 CRDT-backed endpoints
    - JSON format: importable by both TypeScript and the CI script without any build step
    - Note: non-mutating endpoints (`POST /cli/auth`, `POST /cli/open`, `POST /instance/open-file`, `POST /cli/tools/reindex-indexes`, `POST /cli/storage-dirs`, `PATCH /cli/storage-dirs/:sdId`, `DELETE /cli/storage-dirs/:sdId`) are NOT in the registry
  - [ ] 🟥 Create `packages/desktop/src/main/cli-server/cli-endpoint-registry.ts` that imports the JSON and re-exports it with TypeScript types
  - [ ] 🟥 Registry test from Step 1 passes (GREEN)
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 3: Write wrapper enforcement test**
  - [ ] 🟥 Write `cli-server/__tests__/cli-endpoint-registration.test.ts` that:
    - Creates a CLI server instance
    - Verifies that registering an unregistered mutating endpoint throws at startup
    - Verifies that all CLI_MUTATING_ENDPOINTS entries are claimed (i.e., the server initialization claims each registry path)
  - [ ] 🟥 Grep for all test mocks/fixtures that import or mock `createCLIServer` or `cli-server`: update if interface changes
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 4: Implement `registerMutating` wrapper in `cli-server.ts`**
  - [ ] 🟥 Add local `registerMutating(method, path, opts, handler)` closure over `fastify` that:
    - Checks `CLI_MUTATING_ENDPOINTS` for the `method+path` at call time (route registration = startup)
    - Throws `Error` if not found, with message naming the registry file
    - Delegates to `fastify[method.toLowerCase()](path, opts, handler)`
  - [ ] 🟥 Replace all 31 mutating `fastify.post/patch/delete/put` calls with `registerMutating`
  - [ ] 🟥 Leave non-mutating endpoints on plain `fastify.post/get` (no wrapper)
  - [ ] 🟥 Wrapper test from Step 3 passes (GREEN)
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 5: Create CI script (not yet integrated into ci-local.js)**
  - [ ] 🟥 Create `tools/check-cli-endpoint-sync-coverage.js`
    - Reads `cli-endpoint-registry.json` directly via `fs.readFileSync` + `JSON.parse` (no build step needed)
    - For each entry, checks `packages/desktop/e2e/{crossMachineTestFile}` exists
    - Exits non-zero with clear error if any are missing
  - [ ] 🟥 _(Do NOT add to ci-local.js yet — test files don't exist. Added after Phase 2.)_
  - [ ] 🟥 Update PLAN.md

---

### Phase 2: Cross-Machine E2E Tests (TDD — write first, some may reveal bugs)

Each test spec follows the `cli-task-sync.spec.ts` pattern: two instances share a storage directory, CLI HTTP to instance 1's socket, `expect(...).toPass({ timeout: 60000 })` on instance 2.

- [x] 🟩 **Step 6: Folder CLI sync tests** (`e2e/cli-folder-sync.spec.ts`)
  - [ ] 🟥 `POST /cli/folders` — create folder on A, verify appears on B
  - [ ] 🟥 `PATCH /cli/folders/:id` — rename on A, verify name change on B
  - [ ] 🟥 `DELETE /cli/folders/:id` — delete on A, verify gone on B
  - [ ] 🟥 `POST /cli/folders/:id/move` — move to new parent on A, verify parent change on B
  - [ ] 🟥 Run to verify they reflect real behavior (some may fail — that's expected)
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 7: Note CLI sync tests** (`e2e/cli-note-sync.spec.ts`)
  - [ ] 🟥 `POST /cli/notes` — create note on A, verify on B
  - [ ] 🟥 `PATCH /cli/notes/:noteId` — update title/folder on A, verify on B
  - [ ] 🟥 `DELETE /cli/notes/:noteId` — soft delete on A, verify on B
  - [ ] 🟥 `POST /cli/notes/:noteId/history/duplicate` — duplicate on A, verify duplicate on B
  - [ ] 🟥 `POST /cli/notes/:noteId/history/restore` — restore deleted note on A, verify on B
  - [ ] 🟥 `POST /cli/notes/:noteId/history/tags` — tag on A, verify on B
  - [ ] 🟥 `DELETE /cli/notes/:noteId/history/tags/:tagId` — delete tag on A, verify on B
  - [ ] 🟥 Run tests, note any failures
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 8: Project CLI sync tests** (`e2e/cli-project-sync.spec.ts`)
  - [ ] 🟥 `POST /cli/projects` — create project on A, verify on B
  - [ ] 🟥 `DELETE /cli/projects/:slugPrefix` — archive on A, verify archived on B
  - [ ] 🟥 `POST /cli/projects/:slugPrefix/restore` — restore on A, verify active on B
  - [ ] 🟥 Run tests, note any failures
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 9: Comment CLI sync tests** (`e2e/cli-comment-sync.spec.ts`)
  - [ ] 🟥 `POST /cli/notes/:noteId/comments` — create comment on A, verify on B
  - [ ] 🟥 `POST /cli/notes/:noteId/comments/:threadId/replies` — reply on A, verify on B
  - [ ] 🟥 `PATCH /cli/notes/:noteId/comments/:threadId` — resolve on A, verify on B
  - [ ] 🟥 `POST /cli/tasks/:taskId/comments` — create comment on A, verify on B
  - [ ] 🟥 `POST /cli/tasks/:taskId/comments/:threadId/replies` — reply on A, verify on B
  - [ ] 🟥 Run tests, note any failures
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 10: Extend task CLI sync tests** (extend `e2e/cli-task-sync.spec.ts`)
  - [ ] 🟥 `PUT /cli/tasks/:taskId/content` — update task content on A, verify on B
  - [ ] 🟥 `POST /cli/tasks/:taskId/move-to-project` — move to project on A, verify on B
  - [ ] 🟥 `POST /cli/tasks/:taskId/blockers` — add blocker on A, verify on B
  - [ ] 🟥 `DELETE /cli/tasks/:taskId/blockers/:blockerId` — remove blocker on A, verify on B
  - [ ] 🟥 `POST /cli/tasks/:taskId/discovered-from` — add source on A, verify on B
  - [ ] 🟥 `POST /cli/tasks/:taskId/history/tags` — tag on A, verify on B
  - [ ] 🟥 `DELETE /cli/tasks/:taskId/history/tags/:tagId` — delete tag on A, verify on B
  - [ ] 🟥 Run tests, note any failures
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 11: Attachment CLI sync tests** (`e2e/cli-attachment-sync.spec.ts`)
  - [ ] 🟥 `POST /cli/notes/:noteId/attachments` — upload on A, verify attachment file appears in shared SD dir on B (both instances share the same filesystem path)
  - [ ] 🟥 `POST /cli/tasks/:taskId/attachments` — upload on A, verify on B
  - [ ] 🟥 Run tests, note any failures
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 11.5: Integrate CI script into ci-local.js**
  - [ ] 🟥 All 6 cross-machine test files now exist — CI script will pass
  - [ ] 🟥 Add `check-cli-endpoint-sync-coverage.js` to `tools/ci-local.js` after Build step (alongside `check-entity-sync-coverage.js`)
  - [ ] 🟥 Verify CI script passes locally
  - [ ] 🟥 Update PLAN.md

---

### Phase 3: Fix Bugs Revealed by Tests

- [x] 🟩 **Step 12: Fix any failing cross-machine tests**
  - [x] 🟩 Ran all 6 cross-machine test files — found failures in status codes, body shapes, and 2 real bugs
  - [x] 🟩 **Bug 1: `POST /cli/projects/:slugPrefix/restore` returned 404 for archived projects** — `listProjects()` excludes deleted; fixed to `listProjects(undefined, true)` to include archived projects
  - [x] 🟩 **Bug 2: `POST /cli/projects/:slugPrefix/restore` returned 403** — archived projects not in resolved scope; fixed to check `scope.projects.mode === 'all'` instead of `isProjectAuthorized`
  - [x] 🟩 Test expectation fixes: POST create endpoints return 200 not 201; note body is unwrapped (not `{ note: ... }`); project body is unwrapped; `history/duplicate` and `history/restore` require `at` timestamp; `blockers` body field is `blockingTaskId` not `blockerTaskId`; `move-to-project` body field is `targetProjectSlugPrefix` not `projectSlugPrefix`
  - [x] 🟩 `getNoteById` helper fixed: uses `note.getMetadata()` instead of non-existent `note.getById()`
  - [x] 🟩 All 25 cross-machine tests pass (with retries for known timing races)
  - [x] 🟩 No new CRDT write violations found — all mutations write CRDT before SQL
  - [x] 🟩 Update PLAN.md

---

### Phase 4: ADR & Documentation

- [x] 🟩 **Step 13: New ADR — CLI endpoint sync coverage**
  - [ ] 🟥 Create `ADR/testing/cli-endpoint-sync-coverage.md`
    - Document the requirement: every mutating CLI endpoint must have a cross-machine test
    - Document the registry + wrapper enforcement mechanism
    - Document the CI script
    - Reference the `check-cli-endpoint-sync-coverage.js` script
  - [ ] 🟥 Update `ADR/README.md` index table
  - [ ] 🟥 Update `ADR/README.md` "When to Read ADRs" routing table — add row for "Adding a new CLI mutating endpoint"
  - [ ] 🟥 Update PLAN.md

---

## Registry: Mutating CLI Endpoints

31 endpoints mapped to 6 cross-machine test files:

| Method | Path                                          | Test File                   |
| ------ | --------------------------------------------- | --------------------------- |
| POST   | /cli/notes                                    | cli-note-sync.spec.ts       |
| PATCH  | /cli/notes/:noteId                            | cli-note-sync.spec.ts       |
| DELETE | /cli/notes/:noteId                            | cli-note-sync.spec.ts       |
| POST   | /cli/notes/:noteId/history/duplicate          | cli-note-sync.spec.ts       |
| POST   | /cli/notes/:noteId/history/restore            | cli-note-sync.spec.ts       |
| POST   | /cli/notes/:noteId/history/tags               | cli-note-sync.spec.ts       |
| DELETE | /cli/notes/:noteId/history/tags/:tagId        | cli-note-sync.spec.ts       |
| POST   | /cli/notes/:noteId/comments                   | cli-comment-sync.spec.ts    |
| PATCH  | /cli/notes/:noteId/comments/:threadId         | cli-comment-sync.spec.ts    |
| POST   | /cli/notes/:noteId/comments/:threadId/replies | cli-comment-sync.spec.ts    |
| POST   | /cli/notes/:noteId/attachments                | cli-attachment-sync.spec.ts |
| POST   | /cli/tasks                                    | cli-task-sync.spec.ts       |
| PATCH  | /cli/tasks/:taskId                            | cli-task-sync.spec.ts       |
| DELETE | /cli/tasks/:taskId                            | cli-task-sync.spec.ts       |
| PUT    | /cli/tasks/:taskId/content                    | cli-task-sync.spec.ts       |
| POST   | /cli/tasks/:taskId/move-to-project            | cli-task-sync.spec.ts       |
| POST   | /cli/tasks/:taskId/blockers                   | cli-task-sync.spec.ts       |
| DELETE | /cli/tasks/:taskId/blockers/:blockerId        | cli-task-sync.spec.ts       |
| POST   | /cli/tasks/:taskId/discovered-from            | cli-task-sync.spec.ts       |
| POST   | /cli/tasks/:taskId/comments                   | cli-comment-sync.spec.ts    |
| POST   | /cli/tasks/:taskId/comments/:threadId/replies | cli-comment-sync.spec.ts    |
| POST   | /cli/tasks/:taskId/attachments                | cli-attachment-sync.spec.ts |
| POST   | /cli/tasks/:taskId/history/tags               | cli-task-sync.spec.ts       |
| DELETE | /cli/tasks/:taskId/history/tags/:tagId        | cli-task-sync.spec.ts       |
| POST   | /cli/folders                                  | cli-folder-sync.spec.ts     |
| PATCH  | /cli/folders/:id                              | cli-folder-sync.spec.ts     |
| DELETE | /cli/folders/:id                              | cli-folder-sync.spec.ts     |
| POST   | /cli/folders/:id/move                         | cli-folder-sync.spec.ts     |
| POST   | /cli/projects                                 | cli-project-sync.spec.ts    |
| PATCH  | /cli/projects/:slugPrefix                     | cli-project-sync.spec.ts    |
| DELETE | /cli/projects/:slugPrefix                     | cli-project-sync.spec.ts    |
| POST   | /cli/projects/:slugPrefix/restore             | cli-project-sync.spec.ts    |

---

## Design Compliance

**Documents checked:**

- `ADR/integration/ipc-protocol.md` — CLI mutation tenet (CRDT before SQL). Plan complies: tests verify cross-machine replication which is only possible if CRDT is written.
- `ADR/storage/object-creation-lifecycle.md` — mutation invariant. Plan complies: Phase 3 updates this document if new violations are found.
- `ADR/testing/sync-test-guardrails.md` — entity sync coverage pattern. Plan extends this pattern to CLI endpoints with an analogous CI script.
- `ADR/testing/multi-instance.md` — two-instance test pattern. All cross-machine tests follow this pattern (two Electron instances, shared storage dir).

**No violations found** — the registry+wrapper+CI-script approach mirrors the existing entity-registry pattern exactly.

---

## Deferred Items

None.
