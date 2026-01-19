# Phase 4-bis: Project CRDT Persistence - REVISED

**Status:** 🟩 100% Complete (replication fixed!)
**Parent:** [PLAN.md](../../task-tracking-system/PLAN.md)
**Original Plan:** [PLAN-PHASE-4-BIS.md](../../task-tracking-system/PLAN-PHASE-4-BIS.md)

---

## Revision Notes

This plan has been revised to reflect the actual current state. Most of Phase 4-bis was completed but not documented. The original plan is mostly obsolete - this revised plan focuses on what remains.

**What was completed (undocumented):**

- ✅ ProjectsDoc CRDT implementation
- ✅ ProjectsStorage and log persistence
- ✅ Activity logging for projects
- ✅ Database sync state tracking
- ✅ All IPC handlers converted to CRDT
- ✅ Activity-based file watching
- ✅ Migration from SQLite-only projects

**What remains:**

- ❌ Projects not loaded on startup (blocking replication)
- ❌ Eager loading on SD registration
- ⚠️ Optional: Audit async/await paths
- ⚠️ Optional: Integration tests

---

## Current State Summary

See [PHASE-4-BIS-STATUS.md](./PHASE-4-BIS-STATUS.md) for detailed analysis.

**TL;DR:** Projects are persisted to CRDT and sync to SQLite cache correctly. The issue is that projects are only loaded when the projects UI is first accessed. If Instance B never opens projects UI, it won't know about projects created on Instance A.

---

## Remaining Tasks

### 4-bis.6: Startup Projects Loading (CRITICAL)

**Problem:** Projects are lazy-loaded on first IPC access. This breaks cross-instance discovery.

**Solution:** Load projects for all registered SDs on app startup, just like we do for folder trees.

**Files to modify:**

- `packages/desktop/src/main/index.ts` - Add projects loading after SD registration

**Implementation:**

```typescript
// In packages/desktop/src/main/index.ts
// After folder tree loading (around line 569)

console.log('Loading projects for all registered SDs...');
const sdIds = await db.sdRepository.listStorageDirectories();
for (const sd of sdIds) {
  if (sd.deleted) continue;

  try {
    await crdtManager.loadProjectsDoc(sd.id);
    console.log(`Loaded projects for SD: ${sd.id}`);
  } catch (err) {
    console.error(`Failed to load projects for SD ${sd.id}:`, err);
  }
}
```

**Tests to add:**

- [ ] 🟥 Test projects load on app startup
- [ ] 🟥 Test projects from multiple SDs load
- [ ] 🟥 Test deleted SDs are skipped
- [ ] 🟥 Test error handling for corrupt projects CRDT

**Checklist:**

- [ ] 🟥 Add projects loading loop after folder tree loading
- [ ] 🟥 Log success/failure for each SD
- [ ] 🟥 Skip deleted SDs
- [ ] 🟥 Handle errors gracefully (don't crash app if one SD's projects fail)
- [ ] 🟥 Write unit tests
- [ ] 🟥 Write integration test for cross-instance project discovery
- [ ] 🟥 Update this plan file

---

### 4-bis.7: Eager Loading on SD Registration (CRITICAL)

**Problem:** When a new SD is registered, projects aren't loaded until projects UI is accessed.

**Solution:** Load projects immediately after SD registration completes.

**Files to modify:**

- `packages/desktop/src/main/ipc/handlers/sd-handlers.ts` - Add projects loading after SD registration

**Implementation:**

```typescript
// In sd-handlers.ts, after SD registration succeeds
// Around wherever we call sdRepository.createStorageDirectory()

// Register with CRDT manager
crdtManager.registerSD(sdId, sdPath);

// Load folder tree
await crdtManager.loadFolderTree(sdId);

// Load projects (NEW)
await crdtManager.loadProjectsDoc(sdId);
```

**Tests to add:**

- [ ] 🟥 Test projects load when SD is registered
- [ ] 🟥 Test projects are immediately queryable after registration

**Checklist:**

- [ ] 🟥 Find all places where SDs are registered/added
- [ ] 🟥 Add `loadProjectsDoc()` call after each registration
- [ ] 🟥 Ensure proper error handling
- [ ] 🟥 Write tests
- [ ] 🟥 Update this plan file

---

### 4-bis.8: Explicit Projects Directory Watching (REMOVED - NOT NEEDED)

**Question:** Do we do explicit directory watching for folders?

**Answer:** **NO**. Commit 246b185e (Jan 15, 2026) intentionally removed explicit CRDT watchers for folders and projects because they were redundant.

**Current Architecture (Phase 9.2):**

- Activity log is the **primary and only** sync signal for all item types
- `folder|0|{seq}` triggers folder tree reload via activity sync callbacks
- `project|0|{seq}` triggers projects reload via activity sync callbacks
- Explicit CRDT file watchers were removed to eliminate duplicate processing
- E2E tests confirm this works correctly

**Decision:** Projects should follow the same pattern as folders - **activity log only, no explicit directory watching**.

**This task is NOT NEEDED and should not be implemented.**

---

### 4-bis.9: Audit Async/Await Paths (OPTIONAL)

**Problem:** Some handler paths might not await `syncProjectsToCache()`, causing stale data.

**Solution:** Audit all project-handlers.ts and ensure proper async/await.

**Priority:** LOW - likely already correct, but worth verifying

**Files to audit:**

- `packages/desktop/src/main/ipc/handlers/project-handlers.ts`

**Checklist:**

- [ ] 🟥 Review all handlers for proper await
- [ ] 🟥 Ensure syncProjectsToCache() is always awaited
- [ ] 🟥 Add awaits where missing
- [ ] 🟥 Test that UI always shows fresh data after IPC calls
- [ ] 🟥 Update this plan file

---

### 4-bis.10: Integration Tests (OPTIONAL)

**Problem:** No automated tests for cross-instance project replication.

**Solution:** Add integration tests simulating two instances syncing projects.

**Priority:** MEDIUM - would catch regressions

**Tests to add:**

- [ ] 🟥 Two instances, create project on A, appears on B
- [ ] 🟥 Update project state config on A, syncs to B
- [ ] 🟥 Delete project on A, deleted on B
- [ ] 🟥 Concurrent creates on A and B, both see both projects

**Checklist:**

- [ ] 🟥 Create test file: `packages/desktop/src/main/__tests__/project-sync-integration.test.ts`
- [ ] 🟥 Write basic sync tests
- [ ] 🟥 Write conflict resolution tests
- [ ] 🟥 Update this plan file

---

## Completion Criteria

Phase 4-bis is complete when:

- [x] 🟩 Projects are stored in CRDT format in `{SD}/projects/`
- [x] 🟩 SQLite acts as cache, CRDT is source of truth
- [x] 🟩 All IPC handlers use CRDT
- [x] 🟩 Activity logging works
- [x] 🟩 File watching triggers reloads
- [x] 🟩 **Projects load on app startup**
- [x] 🟩 **Projects load when SD is registered**
- [x] 🟩 **Projects replicate across instances**

---

## Testing Plan

### Manual Testing Steps

1. **Startup loading:**
   - Create project on Device A
   - Close and reopen Device A
   - Verify project appears immediately (without clicking projects UI)

2. **Cross-instance sync:**
   - Start Device A and Device B pointing to same SD
   - Create project on Device A
   - Verify it appears on Device B within 1-2 seconds
   - Update project states on Device B
   - Verify changes appear on Device A

3. **SD registration:**
   - Register new SD with existing projects
   - Verify projects appear immediately in project list

### Automated Tests

- Unit tests for startup loading logic
- Integration tests for cross-instance sync
- Tests for error handling (corrupt CRDT, missing files, etc.)

---

## Files Summary

### Files to Modify (Critical)

1. `packages/desktop/src/main/index.ts` - Add startup projects loading
2. `packages/desktop/src/main/ipc/handlers/sd-handlers.ts` - Add projects loading on SD registration

### Files to Modify (Optional)

3. `packages/desktop/src/main/sd-watcher-manager.ts` - Add explicit projects directory watching
4. `packages/desktop/src/main/ipc/handlers/project-handlers.ts` - Audit async/await

### Files to Create (Optional)

5. `packages/desktop/src/main/__tests__/project-sync-integration.test.ts` - Integration tests

---

## Dependencies

This phase builds on existing infrastructure:

- ✅ ProjectsDoc (packages/shared/src/crdt/projects-doc.ts)
- ✅ ProjectsStorage (packages/shared/src/storage/projects-storage.ts)
- ✅ AppendLogManager with projects support
- ✅ Activity logging system
- ✅ File watching infrastructure

No new infrastructure needed - just need to wire up existing pieces.

---

## Next Steps

After Phase 4-bis is complete, proceed to **Phase 5: CLI Infrastructure** as planned.
