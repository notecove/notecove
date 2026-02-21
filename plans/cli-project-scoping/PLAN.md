# CLI Project Scoping - Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-2.md](./QUESTIONS-2.md)

## Design Decisions Summary

- **Auth model**: Expanded with `CLIAccessScope` containing project access (allowlist/all) and storage access (none/sd-scoped/folder-scoped/all)
- **Init flow**: Multiple `--project` flags + `--all-projects`, `--notes` for notes access, `--folder` for folder scoping
- **Notes access**: NOT granted by default. Must explicitly request with `--notes`
- **Task content**: Always available with project access (tasks are core project artifacts)
- **Folder CRUD**: Requires notes access
- **Task folder filtering**: Works without notes access (it's task metadata)
- **Default project**: Required `--project` flag when multi-project auth
- **Backward compat**: Break old format, add version field
- **Approval dialog**: Native dialog with detailed scope summary

## Tasks

### Phase A: Auth Infrastructure (Steps 1-4)

Gets us to "can init with new format and middleware resolves scope" — enables interactive testing.

- [x] 🟩 **Step 1: Auth model expansion (server-side types + store)**
  - [x] 🟩 Write tests for new auth model (serialize/deserialize, lookup, rejection of old format)
  - [x] 🟩 Define new `CLIAccessScope`, `ProjectAccess`, `StorageAccess` types
  - [x] 🟩 Update `CLIAuthorization` with `version: 2`, `scope` field, remove bare `projectSlugPrefix`
  - [x] 🟩 Update `cli-auth-store.ts`: store/load/lookup functions for new format
  - [x] 🟩 Grep for and update all test mocks/fixtures for `CLIAuthorization`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Update CLI init command + config format**
  - [x] 🟩 Write tests for new init flow (multi-project, --notes, --folder flags)
  - [x] 🟩 Update CLI config types (`NotecoveConfig`) to carry scope instead of bare `projectSlugPrefix`
  - [x] 🟩 Add `--project` (repeatable), `--all-projects` flags
  - [x] 🟩 Add `--notes` flag for notes access
  - [x] 🟩 Add `--folder` (repeatable) flag for folder-scoped notes access
  - [x] 🟩 Add `--all-notes` flag
  - [x] 🟩 Update `APIClient.requestCLIAccess()` to send full scope
  - [x] 🟩 Update `.notecove` config format with version + scope
  - [x] 🟩 Reject old-format `.notecove` files with clear error message
  - [x] 🟩 Grep for and update all test mocks/fixtures for `NotecoveConfig`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Update server auth request handler + approval dialog**
  - [x] 🟩 Update `POST /cli/auth` to accept scope in request body
  - [x] 🟩 Update `handleCLIAuthRequest` to show scope details in native dialog
  - [x] 🟩 Store expanded auth with scope on approval
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Scope resolution + preHandler middleware**
  - [x] 🟩 Write tests for scope resolution (scope → concrete projectIds, sdIds, folderIds)
  - [x] 🟩 Create `resolveAccessScope()` helper: takes `CLIAccessScope` + database, returns resolved IDs
  - [x] 🟩 Handle edge cases: project not found, SD not found, stale folder IDs
  - [x] 🟩 Add `request.resolvedScope` to Fastify request type
  - [x] 🟩 Resolve scope once per request in preHandler, attach to request
  - [x] 🟩 Update PLAN.md

### Phase B: Endpoint Enforcement (Steps 5-8)

Each step adds scoping to a group of endpoints. Can be tested interactively after each step.

- [x] 🟩 **Step 5: Enforce scoping on task endpoints**
  - [x] 🟩 Write tests: `isProjectAuthorized` and `isTaskAuthorized` unit tests (10 tests)
  - [x] 🟩 Export and implement `isProjectAuthorized()` and `isTaskAuthorized()` helpers
  - [x] 🟩 `POST /cli/tasks` - force authorized project, reject if project not in scope
  - [x] 🟩 `GET /cli/tasks/:id` - verify task.projectId in authorized projects
  - [x] 🟩 `PATCH /cli/tasks/:id` - verify task.projectId in authorized projects
  - [x] 🟩 `DELETE /cli/tasks/:id` - verify task.projectId in authorized projects
  - [x] 🟩 `PUT /cli/tasks/:id/content` - verify task.projectId in authorized projects
  - [x] 🟩 `GET /cli/tasks` - filter by authorized projects (default if not specified)
  - [x] 🟩 `GET /cli/tasks/search` - filter by authorized projects
  - [x] 🟩 `GET /cli/tasks/ready` - filter by authorized projects
  - [x] 🟩 Task comments (`GET/POST /cli/tasks/:id/comments`, `POST .../replies`) - verify parent task
  - [x] 🟩 Task relations (children, blockers, discovered-from GET/POST/DELETE) - verify parent task
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 6: Enforce scoping on note endpoints**
  - [x] 🟩 Write tests: `hasNotesAccess` and `isNoteAuthorized` unit tests (11 tests)
  - [x] 🟩 Implement `hasNotesAccess()` and `isNoteAuthorized()` helpers (exported)
  - [x] 🟩 `GET /cli/notes` - require notes access, filter by authorized SDs/folders
  - [x] 🟩 `GET /cli/notes/:id` - require notes access, verify note.sdId in scope, folder in scope
  - [x] 🟩 `POST /cli/notes` - require notes access, verify target SD/folder in scope
  - [x] 🟩 `PATCH /cli/notes/:id` - require notes access, verify note in scope
  - [x] 🟩 `DELETE /cli/notes/:id` - require notes access, verify note in scope
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Enforce scoping on folder endpoints**
  - [x] 🟩 Write tests: `isSdAuthorized` unit tests (4 tests)
  - [x] 🟩 Implement `isSdAuthorized()` helper (exported)
  - [x] 🟩 `GET /cli/folders` - require notes access, filter by authorized SDs
  - [x] 🟩 `GET /cli/folders/:id` - require notes access, verify folder.sdId in scope
  - [x] 🟩 `POST /cli/folders` - require notes access, verify target SD in scope
  - [x] 🟩 `PATCH /cli/folders/:id` - require notes access, verify folder in scope
  - [x] 🟩 `DELETE /cli/folders/:id` - require notes access, verify folder in scope
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Enforce scoping on project, search, open endpoints**
  - [x] 🟩 `GET /cli/projects` - filter to authorized projects only
  - [x] 🟩 `GET /cli/projects/:slug` - verify slug in authorized projects (403 if unauthorized)
  - [x] 🟩 `GET /cli/search` - scope to authorized projects (tasks) + authorized SDs/folders (notes)
  - [x] 🟩 `POST /cli/open` - verify resource is in scope (tasks by project, notes by SD/folder)
  - [x] 🟩 Update PLAN.md

### Phase C: CLI Polish (Steps 9-10)

- [x] 🟩 **Step 9: CLI multi-project default project handling**
  - [x] 🟩 Write tests: `getProjectSlug` unit tests (5 tests) for multi-project detection
  - [x] 🟩 Create `getProjectSlug()` helper in `packages/cli/src/utils/index.ts`
  - [x] 🟩 Update all 8 task commands with `--project` flag: list, create, show, delete, search, ready, change, comments (3 subcommands)
  - [x] 🟩 Clear error message when --project is needed but not provided (exits with slug list)
  - [x] 🟩 `notecove debug` already shows current scope (done in Step 2)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 10: Update website CLI docs**
  - [x] 🟩 Update `website/features/cli.md` with authentication/access control section, init examples, multi-project usage, updated task command examples, and AI integration setup
  - [x] 🟩 Update PLAN.md with final status

## Deferred Items

None

## Design Compliance

- **ADR/storage/format-design.md**: Data model correctly uses SD as isolation boundary for notes/folders; projects scoped to single SD. Plan enforces these boundaries.
- **ADR/storage/Storage_Implementation_Tenets.md**: "UI should only read from database, never raw files" — CLI follows same principle, all data via SQLite + CRDT manager.
- **ADR/integration/ipc-protocol.md**: Auth dialog already migrated to native dialog (previous feature). No IPC changes needed.
- **ADR/testing/unit-tests.md**: Comprehensive unit tests planned for each phase.

## Plan Critique Notes

- **Reordered from original**: Init flow (was Step 8) moved to Step 2, auth handler (was Step 9) moved to Step 3. This enables interactive testing before enforcement work begins.
- **Merged scope resolution + middleware** (were Steps 2-3) into single Step 4 — they're tightly coupled and small individually.
- **Added missing items**: APIClient.requestCLIAccess changes, NotecoveConfig type updates, debug command scope display.
- **Phased structure**: Phase A (auth infra) → Phase B (enforcement) → Phase C (polish) provides clear milestones.
