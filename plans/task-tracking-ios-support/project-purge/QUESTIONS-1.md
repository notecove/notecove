# Project Purge — Phase 1 Questions

## Exploration Summary

Four parallel explorations were conducted:

1. **Deletion/Tombstone System** — Permanent deletion uses tombstones in `{SD}/deleted/{profileId}.{instanceId}.log` with format `type|id|timestamp|vectorclock_json`. Desktop has `permanentlyDeleteNote()` and `permanentlyDeleteTask()`. iOS has equivalent methods in `CRDTManager+Deletion.swift`. Both follow: record tombstone → delete physical files → hard delete from DB.

2. **Project CRDT & Archive** — `ProjectsDoc` is a singleton Yjs document per SD. Projects have a `deleted: boolean` metadata field for soft delete. No `purged` flag exists. Tasks reference projects via `tasks.project_id` foreign key. `extractAllProjects()` returns all projects including soft-deleted ones.

3. **Desktop Window Management** — `ProjectWindowManager` maintains 1:1 project→BrowserWindow mapping. `handleDeleteProject` already closes the project window before soft-deleting. `closeProjectWindow(projectId)` and `closeProjectWindowsForSD()` methods exist. Events: `project:windowClosed`, `project:deleted`.

4. **ADR Review** — Key tenets: deletion wins on concurrent operations; physical file existence is ground truth; vector clocks determine causality. Deletion logs are per-instance, single-writer. Tombstones are superseded when items exist with causally-later vector clocks.

---

## Relevant Design Documents

| Document                               | Relevance                                                       |
| -------------------------------------- | --------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | Deletion log format, vector clock structure, directory sharding |
| `ADR/Storage_Implementation_Tenets.md` | Deletion-wins tiebreaker, physical file as ground truth         |
| `ADR/storage/yjs-sync-architecture.md` | Cross-instance coordination, state vectors                      |
| `ADR/storage/supplemental.md`          | Cross-platform sync, activity sync edge cases                   |
| `ADR/testing/README.md`                | Testing strategy selection guide                                |
| `ADR/testing/multi-instance.md`        | Two-instance shared storage testing                             |
| `ADR/testing/sloppy-sync.md`           | FileSyncSimulator for unreliable sync                           |
| `ADR/testing/crdt-inspection.md`       | Deletion log validation                                         |
| `ADR/testing/ios-testing.md`           | iOS XCTest patterns                                             |

---

## Verification Strategy

This feature involves: CRDT/sync operations, cross-machine scenarios, storage format changes (new `purged` field), UI on both platforms, and iOS.

| Strategy                   | Application                                                                    | Reference                        |
| -------------------------- | ------------------------------------------------------------------------------ | -------------------------------- |
| **Unit Tests**             | TDD baseline: `purged` flag in ProjectsDoc, purge logic, vector clock handling | `ADR/testing/unit-tests.md`      |
| **Multi-Instance Testing** | Verify purge propagates between two Electron instances sharing storage         | `ADR/testing/multi-instance.md`  |
| **Sloppy Sync**            | Test purge behavior with realistic cloud sync delays and out-of-order delivery | `ADR/testing/sloppy-sync.md`     |
| **CRDT Inspection**        | Validate deletion logs contain correct tombstones for all purged tasks         | `ADR/testing/crdt-inspection.md` |
| **E2E Playwright**         | Desktop UI: purge button in archived projects view, confirmation dialog        | `ADR/testing/e2e-playwright.md`  |
| **iOS XCTest**             | iOS: purge action in archived projects list, CRDT bridge operations            | `ADR/testing/ios-testing.md`     |

---

## Questions

### Q1: Should purge soft-delete tasks first, or directly permanently delete them?

The existing `permanentlyDeleteTask()` has a `skipDeletedCheck` parameter — when `true`, it skips verifying the task is already soft-deleted before permanently deleting. Two options:

- **Option A**: Directly permanently delete (call `permanentlyDeleteTask(ctx, taskId, true)` for each task, regardless of soft-delete status). Simpler, fewer steps.
- **Option B**: Soft-delete all tasks first, then permanently delete them. More consistent with existing two-stage pattern but adds unnecessary intermediate state.

**My recommendation**: Option A — directly permanently delete. The `handleEmptyTaskTrash` already uses `skipDeletedCheck: true` for this purpose.

A

### Q2: Should the project row itself be kept or hard-deleted after purge?

The `tasks.project_id` has a foreign key referencing `projects.id` (non-cascading). Options:

- **Option A**: Keep project row with `purged = true` and `deleted = true` forever. Referential integrity preserved, project history visible.
- **Option B**: Hard-delete project row and all task rows. Cleaner, but requires careful FK handling and means project slug prefix could be reused.

**My recommendation**: Option A — keep the row with `purged = true`. The project is already "archived" (`deleted = true`), and keeping the metadata (name, slug) prevents confusion and maintains referential integrity. The purged flag prevents restoration.

B - I do want to be able to reuse project slugs after delete

### Q3: What about task CRDT documents that may not yet be in the local database?

In a multi-instance scenario, instance A has tasks that instance B hasn't synced yet. When B purges the project:

- B only knows about tasks in its local DB
- A may have tasks B doesn't know about
- When A syncs, it will see the purge and should handle its extra tasks

**My recommendation**: Each instance purges what it knows locally. When DeletionSync runs on other instances, they will see the tombstones and clean up. Tasks that exist on other instances but not in the purging instance's DB will be handled by the existing deletion discovery mechanism — when those instances see the `purged` flag on the project, they should also permanently delete their local tasks for that project.

Agree

### Q4: Close window on archive — where should this be hooked?

The prompt says "on archive (not purge, just archive), if there's a project window open for that project on desktop, we should close it." The current `handleDeleteProject` already does this, but `handleDeleteProject` is the **soft-delete** handler (archive). So this is already implemented?

Let me verify: `handleDeleteProject` sets `deleted: true` via `projectsDoc.deleteProject(projectId)` and closes the window before that. This means archiving already closes the window on the instance performing the archive.

**Question**: Is the close-on-archive behavior already working as expected, or is there a case where it's not closing (e.g., archive triggered from a different window, or from sync)?

No idea if it works, I've been a little afraid to use it.

### Q5: Website documentation update needed?

The feature docs at `website/features/tasks-projects.md` mention:

- "Window Cleanup: Deleting a project automatically closes its window"
- No mention of purge or permanent project deletion

Should the website docs be updated to describe the purge feature? This would be a new feature for the "Project Windows" or "Cross-Instance Sync" sections.

yes

### Q6: Should purge be available on iOS as well?

The prompt doesn't specify iOS-only or desktop-only. Both platforms support archiving. Should both support purging?

**My recommendation**: Yes, both platforms. iOS already has `permanentlyDeleteNote()` in `CRDTManager+Deletion.swift` that handles the tombstone + physical deletion pattern for individual items. The purge action would enumerate tasks and call this for each, then set `purged: true` on the project CRDT.

yes

### Q7: Confirmation dialog before purge?

Purge is irreversible and deletes all tasks. Should there be a confirmation dialog? What should it say?

**My recommendation**: Yes, a strong confirmation. Something like: "Permanently delete all tasks in '{projectName}'? This cannot be undone. {taskCount} task(s) will be permanently deleted."

yes

### Q8: Should the project itself be recorded in the deletion log?

Currently, deletion logs record notes, tasks, folders, and projects. When purging:

- Each task gets a tombstone entry (type `task`)
- Should the project itself also get a tombstone entry (type `project`)?

The project is NOT being hard-deleted (per Q2 recommendation — kept with `purged = true`). But a tombstone might be useful for other instances to discover the purge action.

**My recommendation**: No project tombstone needed. The `purged: true` CRDT flag syncs via the ProjectsDoc Yjs document. Other instances will see the flag and can then purge their local tasks. Tombstones are for items whose physical files are being deleted; the project CRDT stays.

Agree, the CRDT stuff already syncs.
