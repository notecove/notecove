# CLI Project Scoping - Implementation Plan

**Overall Progress:** `20%`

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

- [ ] 🟥 **Step 3: Update server auth request handler + approval dialog**
  - [ ] 🟥 Update `POST /cli/auth` to accept scope in request body
  - [ ] 🟥 Update `handleCLIAuthRequest` to show scope details in native dialog
  - [ ] 🟥 Store expanded auth with scope on approval
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 4: Scope resolution + preHandler middleware**
  - [ ] 🟥 Write tests for scope resolution (scope → concrete projectIds, sdIds, folderIds)
  - [ ] 🟥 Write tests for middleware (attaches resolved scope to request)
  - [ ] 🟥 Create `resolveAccessScope()` helper: takes `CLIAccessScope` + database, returns resolved IDs
  - [ ] 🟥 Handle edge cases: project not found, SD not found, stale folder IDs
  - [ ] 🟥 Extend `request.cliAuth` to include resolved scope
  - [ ] 🟥 Resolve scope once per request in preHandler, attach to request
  - [ ] 🟥 Update PLAN.md

### Phase B: Endpoint Enforcement (Steps 5-8)

Each step adds scoping to a group of endpoints. Can be tested interactively after each step.

- [ ] 🟥 **Step 5: Enforce scoping on task endpoints**
  - [ ] 🟥 Write tests: task CRUD returns 403 for unauthorized project, list/search filters correctly
  - [ ] 🟥 `POST /cli/tasks` - force authorized project, reject if project not in scope
  - [ ] 🟥 `GET /cli/tasks/:id` - verify task.projectId in authorized projects
  - [ ] 🟥 `PATCH /cli/tasks/:id` - verify task.projectId in authorized projects
  - [ ] 🟥 `DELETE /cli/tasks/:id` - verify task.projectId in authorized projects
  - [ ] 🟥 `PUT /cli/tasks/:id/content` - verify task.projectId in authorized projects
  - [ ] 🟥 `GET /cli/tasks` - filter by authorized projects (default if not specified)
  - [ ] 🟥 `GET /cli/tasks/search` - filter by authorized projects
  - [ ] 🟥 `GET /cli/tasks/ready` - filter by authorized projects
  - [ ] 🟥 Task comments (`GET/POST /cli/tasks/:id/comments`, `POST .../replies`) - verify parent task
  - [ ] 🟥 Task relations (children, blockers, discovered-from GET/POST/DELETE) - verify parent task
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 6: Enforce scoping on note endpoints**
  - [ ] 🟥 Write tests: note operations return 403 without notes access, folder scoping works
  - [ ] 🟥 `GET /cli/notes` - require notes access, filter by authorized SDs/folders
  - [ ] 🟥 `GET /cli/notes/:id` - require notes access, verify note.sdId in scope, folder in scope
  - [ ] 🟥 `POST /cli/notes` - require notes access, verify target SD/folder in scope
  - [ ] 🟥 `PATCH /cli/notes/:id` - require notes access, verify note in scope
  - [ ] 🟥 `DELETE /cli/notes/:id` - require notes access, verify note in scope
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 7: Enforce scoping on folder endpoints**
  - [ ] 🟥 Write tests: folder operations return 403 without notes access, SD scoping works
  - [ ] 🟥 `GET /cli/folders` - require notes access, filter by authorized SDs
  - [ ] 🟥 `GET /cli/folders/:id` - require notes access, verify folder.sdId in scope
  - [ ] 🟥 `POST /cli/folders` - require notes access, verify target SD in scope
  - [ ] 🟥 `PATCH /cli/folders/:id` - require notes access, verify folder in scope
  - [ ] 🟥 `DELETE /cli/folders/:id` - require notes access, verify folder in scope
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 8: Enforce scoping on project, search, open endpoints**
  - [ ] 🟥 Write tests: project list filtered, search scoped, open verified
  - [ ] 🟥 `GET /cli/projects` - filter to authorized projects only
  - [ ] 🟥 `GET /cli/projects/:slug` - verify slug in authorized projects
  - [ ] 🟥 `GET /cli/search` - scope to authorized projects + authorized SDs (if notes access)
  - [ ] 🟥 `POST /cli/open` - verify resource is in scope
  - [ ] 🟥 Update PLAN.md

### Phase C: CLI Polish (Steps 9-10)

- [ ] 🟥 **Step 9: CLI multi-project default project handling**
  - [ ] 🟥 Write tests: commands require --project when multi-project auth
  - [ ] 🟥 Update `getConfigOrFail()` to detect multi-project auth
  - [ ] 🟥 Update task/note/folder commands to require `--project` when scope has multiple projects
  - [ ] 🟥 Clear error message when --project is needed but not provided
  - [ ] 🟥 Update `notecove debug` to show current scope
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 10: Update website CLI docs**
  - [ ] 🟥 Update `website/features/cli.md` with new init examples and access model
  - [ ] 🟥 Update PLAN.md with final status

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
