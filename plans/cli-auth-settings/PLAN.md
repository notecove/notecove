# Feature Implementation Plan: CLI Auth Settings + Project Nav Refactor

**Overall Progress:** `95%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Three areas of work in this branch:

1. **CLI Auth Settings Tab** — New settings tab to view/manage CLI authorization keys
2. **Project Management → Left Nav** — Move project CRUD from Settings dialog into left nav (matching smart folder pattern)
3. **Website Documentation** — Settings tab screenshots + CLI auth management docs

---

## Tasks

### Part 1: CLI Auth Settings Tab

- [x] 🟩 **Step 1: Tests + implementation for CLIAuthSettings component (RED→GREEN)**
  - [x] 🟩 Write `CLIAuthSettings.test.tsx` — renders empty state, renders list of auths, displays full scope details, masked secret with reveal, revoke single key with confirmation, revoke all with confirmation, calls correct IPC APIs
  - [x] 🟩 Update `SettingsDialog.test.tsx` — verify "CLI Keys" tab appears between Web Server and Recovery; add `cliAuth` mock to mockElectronAPI
  - [x] 🟩 Verify tests fail (RED)
  - [x] 🟩 Create `Settings/CLIAuthSettings.tsx`
  - [x] 🟩 Load authorizations via `window.electronAPI.cliAuth.listAuthorizations()`
  - [x] 🟩 Display each auth: cwd path, creation date, full scope details (project access mode + slugs, notes access mode + SD IDs, folder access details)
  - [x] 🟩 Masked secret with reveal toggle per key
  - [x] 🟩 Revoke button per key with confirmation dialog
  - [x] 🟩 "Revoke All" button with confirmation dialog
  - [x] 🟩 Empty state when no keys exist
  - [x] 🟩 Register tab in `SettingsDialog.tsx` after Web Server, before Recovery (label: "CLI Keys", electronOnly: true)
  - [x] 🟩 Verify tests pass (GREEN)
  - [x] 🟩 Update PLAN.md

### Part 2: Project Management → Left Nav

- [x] 🟩 **Step 2: Wrap ProjectSettingsPanel in a Dialog (RED→GREEN)**
  - [x] 🟩 Write tests for `ProjectSettingsDialog` — opens with projectId, renders ProjectSettingsPanel inside a Dialog, closes on onClose
  - [x] 🟩 Verify tests fail (RED)
  - [x] 🟩 Create `Settings/ProjectSettingsDialog.tsx` wrapping `ProjectSettingsPanel` in a MUI `Dialog` (replaces back-arrow navigation with dialog close)
  - [x] 🟩 Verify tests pass (GREEN)
  - [x] 🟩 Update PLAN.md

  > **Why first**: Steps 3-4 need this dialog for the Edit action. Building it first avoids a dependency gap.

- [x] 🟩 **Step 3: Tests for updated ProjectsSection (RED)**
  - [x] 🟩 Add tests for: `+` button in header opens CreateProjectDialog, `...` overflow menu on heading with "Show Deleted" toggle, three-dot menu on active project items (Edit / Delete), three-dot menu on deleted project items (Restore / Purge Forever), delete confirmation dialog, purge confirmation dialog, `includeDeleted` toggling via "Show Deleted"
  - [x] 🟩 Verify tests fail (RED)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Implement ProjectsSection enhancements (GREEN)**
  - [x] 🟩 Add `includeDeleted` state, toggle via "Show Deleted" in overflow menu, pass to `useProjects(includeDeleted)`
  - [x] 🟩 Add `+` (AddIcon) button to header — opens `CreateProjectDialog` (managed internally in ProjectsSection)
  - [x] 🟩 Add `...` (MoreHorizIcon) overflow menu on heading with "Show Deleted" toggle item
  - [x] 🟩 Add MoreVertIcon three-dot menu to each project item
  - [x] 🟩 Active projects: Edit (opens ProjectSettingsDialog) / Delete (confirmation dialog → `window.electronAPI.project.delete()`)
  - [x] 🟩 Deleted projects: Restore (`window.electronAPI.project.restore()`) / Purge Forever (confirmation dialog → `window.electronAPI.project.purge()`)
  - [x] 🟩 Show "Deleted" chip on deleted project items
  - [x] 🟩 Grep for and update all test mocks/fixtures for ProjectsSection
  - [x] 🟩 Verify tests pass (GREEN)
  - [x] 🟩 Update PLAN.md

  > **Note**: `CreateProjectDialog` and `ProjectSettingsPanel` stay in `Settings/` — no file moves needed since they're still valid component locations.

- [x] 🟩 **Step 5: Remove Projects tab from Settings dialog**
  - [x] 🟩 Remove `ProjectsSettings` import and tab entry from `SettingsDialog.tsx`
  - [x] 🟩 Update `SettingsDialog.test.tsx` to no longer expect "Projects" tab
  - [x] 🟩 Verify all tests pass
  - [x] 🟩 Update PLAN.md

### Part 3: Website Documentation

- [x] 🟩 **Step 6: Add settings documentation page**
  - [x] 🟩 Create `website/src/content/guide/settings.md` documenting all settings tabs
  - [x] 🟩 Sections for each tab: Storage Directories, User, Appearance, Link Previews, CLI Keys, Web Server, Recovery, Advanced
  - [x] 🟩 Screenshot image placeholders for each tab (user provides actual screenshots)
  - [x] 🟩 Document CLI auth key management (view scope, reveal secret, revoke)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Update CLI feature docs**
  - [x] 🟩 Add "Managing CLI Keys" section to `website/src/content/features/cli.md` linking to the settings guide
  - [x] 🟩 Mention the CLI Keys settings tab for reviewing/revoking access
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Update tasks-projects feature docs**
  - [x] 🟩 Update project management section in `website/src/content/features/tasks-projects.md` to reflect nav-based management (no longer in Settings)
  - [x] 🟩 Update PLAN.md

### Part 4: E2E Tests

- [x] 🟩 **Step 9: Write E2E tests for CLI Auth Settings and Project Nav Management**
  - [x] 🟩 Write `e2e/cli-auth-settings.spec.ts` — tab visibility, empty state, scope display, secret masking, revoke single, revoke all
  - [x] 🟩 Write `e2e/project-nav-management.spec.ts` — create button, overflow menu, three-dot menus, Edit/Delete/Restore/Purge actions
  - [x] 🟩 Update PLAN.md

### Final

- [ ] 🟨 **Step 10: Full CI run and code review**
  - [x] 🟩 Run `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`
  - [ ] 🟥 Run iOS build (N/A — packages/ios not in this worktree; no iOS code changed)
  - [x] 🟩 Run website build
  - [ ] 🟥 Self code review
  - [ ] 🟥 Fix any issues found
  - [ ] 🟥 Update PLAN.md to 100%

## Post-Plan Changes

- **"Storage" → "Notes" label rename**: User feedback that "Storage" scope label was confusing. Changed to "Notes" / "No notes access" / "All notes" in component, unit tests, E2E tests, and website docs.

## Deferred Items

None.

## Design Compliance

- **IPC protocol**: No new IPC channels needed — `cli-auth:list` and `cli-auth:revoke` already exist; project CRUD IPCs (`delete`, `restore`, `purge`, `list`) also exist
- **Component patterns**: Follows existing Settings tab pattern (WebServerSettings as reference) and Smart Folder nav pattern (SmartFolderPanel as reference)
- **Type system**: `CLIAuthorization` and related types already defined in `cli-types.d.ts`; `ProjectCache` type already has `deleted` flag

## Critique Notes (Phase 3)

Changes from original plan:

1. **Merged Steps 2+3 into Step 1**: Registering the tab in SettingsDialog is part of making the component test pass — no point separating them
2. **Reordered Part 2**: ProjectSettingsDialog wrapper now comes FIRST (Step 2) since the three-dot Edit action depends on it
3. **Split test-writing from implementation per TDD**: Steps 3+4 are a clean RED→GREEN pair for ProjectsSection
4. **Added explicit `includeDeleted` state management** as a sub-item — the current component doesn't have this and it's needed for "Show Deleted"
5. **Clarified file locations**: CreateProjectDialog and ProjectSettingsPanel stay in `Settings/`, no unnecessary file moves
6. **Reduced from 12 steps to 9**: Eliminated artificial boundaries that didn't add value
