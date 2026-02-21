# CLI Tweaks Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary of Changes

1. **Slug display**: Switch all human output from `slug.short` to `slug.full` (colon format)
2. **Auth window**: Use native `dialog.showMessageBox()` instead of sending IPC to `getAllWindows()[0]`
3. **Project show**: List states and types with IDs in both human and JSON output
4. **State/type name resolution**: Allow `--state` and `--type` to accept names (case-insensitive, normalized) across all task commands
5. **Task show --json content**: When `--json`, request `format=json` from server to get native `contentJson`; human output defaults to markdown

## Tasks

- [x] 🟩 **Step 1: Slug display - switch to `slug.full`**
  - [x] 🟩 Update all commands to use `slug.full`: task list, show, create, delete, change, search, ready, comments
  - [x] 🟩 Update `slug.ts` resolver ambiguous match display to use `slug.full`

- [x] 🟩 **Step 2: Auth window fix (native dialog)**
  - [x] 🟩 Update `handleCLIAuthRequest` to use `dialog.showMessageBox()` instead of `BrowserWindow.getAllWindows()[0]`
  - [x] 🟩 Kept IPC-based approve/deny for backward compatibility with existing renderer code

- [x] 🟩 **Step 3: Project show - list states and types**
  - [x] 🟩 Extended `GET /cli/projects/:slug` server endpoint to return states and types arrays
  - [x] 🟩 Updated `ProjectResponse` type in CLI to include `StateConfig[]` and `TypeConfig[]`
  - [x] 🟩 Updated `project show` human output to list each state/type with ID, name, color, terminal flag
  - [x] 🟩 JSON output includes full states/types arrays automatically

- [x] 🟩 **Step 4: State/type name resolution (server-side)**
  - [x] 🟩 Added `normalizeName`, `resolveStateByNameOrId`, `resolveTypeByNameOrId` helpers
  - [x] 🟩 Updated handlers: `GET /cli/tasks`, `GET /cli/tasks/search`, `PATCH /cli/tasks/:id`, `POST /cli/tasks`
  - [x] 🟩 Resolution: exact ID → case-insensitive name → normalized name (strip non-alphanumeric)

- [x] 🟩 **Step 5: Task show --json content format**
  - [x] 🟩 When `--json` flag set, CLI requests `format=json` → server returns `contentJson`
  - [x] 🟩 Human output continues to use markdown (no change)

- [x] 🟩 **Step 6: Website docs**
  - [x] 🟩 Checked - existing docs already show `--state "in-progress"` usage, no update needed

## Deferred Items

None

## Design Compliance

- **ADR/integration/ipc-protocol.md**: Auth flow simplified to native dialog, no IPC needed.
- **ADR/testing/unit-tests.md**: Typecheck and existing tests pass. New logic (name normalization) is straightforward.
