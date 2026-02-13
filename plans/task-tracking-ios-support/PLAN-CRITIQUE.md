# Plan Critique Summary

**Date:** 2026-02-13
**Status:** ✅ Plan Ready for Implementation

---

## Critical Updates Made

### 1. Added Phase 7A.0: JavaScript Bridge Task Operations (CRITICAL)

**Issue**: Original plan assumed task-specific bridge methods existed, but they don't.

**Solution**: Added Phase 7A.0 to create `packages/shared/src/ios-bridge/task-operations.ts` with:

- `extractTaskInfo()` - Extract full task metadata
- `updateTaskState()`, `updateTaskPriority()`, `updateTaskType()`, `updateTaskColor()`
- `setTaskParent()`, `addBlockingTask()`, `removeBlockingTask()`, `addDiscoveredFromTask()`

**Key Discovery**: Tasks are notes with `isTask: true`, so:

- ✅ Can reuse `createNote()` for task creation
- ✅ Comment operations already work
- ✅ Stored in separate `tasks/` directory (per ADR)

### 2. Added Task Attachment Support (Feature Parity)

**Scope**: Phase 7E.1 now includes full task attachment support:

- Photo/video picker integration
- Document picker for PDFs
- Reuse existing attachment viewers
- Sync via existing attachment infrastructure

**Rationale**: Desktop supports task attachments, iOS should too for feature parity.

### 3. Clarified Offline Behavior

**Issue**: Plan mentioned "offline indicators" which was confusing.

**Clarification**: No special offline handling needed:

- App writes to local CRDT/filesystem
- Cloud storage handles sync transparently
- Tasks use same infrastructure as notes
- No online/offline detection required

---

## Design Document Compliance

### ✅ Verified Against ADRs:

1. **`ADR/storage/format-design.md`**
   - Directory sharding: `tasks/{first}/{second}/{taskId}/` ✅
   - Filename format: `{profileId}.{instanceId}.{timestamp}.crdtlog` ✅
   - Activity log format: `task|taskId|sequenceNumber` ✅
   - Log rotation at 10MB ✅
   - Sequence numbers per-item ✅

2. **`CRDTManager+Notes.swift` patterns**
   - Save pattern: get sequence → append log → record activity ✅
   - Snapshot + log architecture ✅
   - Auto-save on view disappear ✅

3. **`ios-bridge/` architecture**
   - Tasks extend NoteInfo in types.ts ✅
   - Tasks are NoteDoc CRDT with task metadata ✅
   - Task relationships in `relationships` Y.Map ✅

### No Violations Found

---

## Ordering Analysis

### ✅ Good Ordering:

1. **Phase 7A.0 before 7A.1**: Create bridge operations before iOS uses them
2. **CRDT before UI**: Backend-first approach enables TDD
3. **Unit tests before implementation**: TDD per user requirement
4. **Task editing before relationships**: Core CRUD before advanced features
5. **Relationships before Kanban**: Need task updates working before drag-drop

### Feedback Loop:

| Phase | Interactive Test Point | What Can Be Verified              |
| ----- | ---------------------- | --------------------------------- |
| 7A.2  | Task Creation UI       | Create task, see in list          |
| 7A.3  | Task Editing UI        | Change state/priority/type/color  |
| 7A.5  | Bidirectional Sync     | iOS ↔ Desktop sync                |
| 7B.2  | Relationship UI        | Parent, blockers, discovered-from |
| 7C.2  | Project Creation       | Create project on iOS             |
| 7D.2  | Kanban View            | Drag-drop to change state         |

---

## Risk Assessment

### High-Risk Areas (Mitigated):

1. **Sequence Number Synchronization**
   - Risk: Activity log and CRDT log sequence mismatch → sync breaks
   - Mitigation: Unit tests verify match on every write ✅
   - Additional: Integration test after each phase ✅

2. **CRDT Merge Conflicts**
   - Risk: Concurrent edits on iOS + desktop
   - Mitigation: E2E tests in 7A.5 and 7F.1 ✅
   - Note: Yjs CRDT handles merges automatically

3. **Missing Bridge Methods**
   - Risk: Implementation blocked waiting for bridge code
   - Mitigation: Phase 7A.0 creates all needed methods FIRST ✅

4. **Performance with Large Lists**
   - Risk: 1000+ tasks cause UI lag
   - Mitigation: Performance testing in 7F.2 ✅
   - Note: Existing iOS task list already handles display well

5. **Drag-and-Drop State Machine**
   - Risk: Complex interaction, stuck states
   - Mitigation: Comprehensive UI tests in 7D.3 ✅

---

## Architecture Decisions

### Tasks Are Notes

Tasks are stored as notes with additional metadata:

- Same CRDT document type (`NoteDoc`)
- Stored in separate `tasks/` directory
- Flag: `isTask: true` in metadata
- Additional fields: `projectId`, `stateId`, `priority`, etc.
- Relationships: `Y.Map('relationships')` with `blockers` and `discoveredFrom` arrays

**Implications**:

- ✅ Can reuse note infrastructure (comments, attachments, editor)
- ✅ Simpler architecture (one CRDT type)
- ✅ Easier sync (same patterns)
- ⚠️ Need task-specific helper methods (hence Phase 7A.0)

### Storage Structure

```
{SD}/
├── notes/{first}/{second}/{noteId}/
│   └── logs/, snapshots/, attachments/
├── tasks/{first}/{second}/{taskId}/  # Separate from notes
│   └── logs/, snapshots/, attachments/
└── projects/
    └── logs/, snapshots/
```

**Why separate `tasks/` directory?**

- Organizational clarity
- Different activity log type (`task` vs `note`)
- Easier to manage/debug separately
- Follows ADR specification

---

## Test Strategy Confirmed

### TDD Workflow (Per User Requirement):

1. **Write Failing Test** → 2. **Implement** → 3. **Refactor** → 4. **UI Test**

**Test Coverage**:

- Unit tests: 80%+ for CRDT operations
- UI tests: 100% of user flows
- E2E tests: 100% of sync scenarios

**Test Files**:

- `packages/shared/src/ios-bridge/__tests__/task-operations.test.ts` - Bridge unit tests
- `packages/ios/NoteCoveTests/TaskCRDTTests.swift` - iOS unit tests
- `packages/ios/NoteCoveUITests/TaskEditingUITests.swift` - UI tests
- `packages/desktop/e2e/ios-task-sync.spec.ts` - E2E sync tests

---

## File Summary

### New Files (13):

**Shared:**

- `packages/shared/src/ios-bridge/task-operations.ts`

**iOS:**

- `packages/ios/NoteCove/Views/CreateTaskView.swift`
- `packages/ios/NoteCove/Views/TaskPickerView.swift`
- `packages/ios/NoteCove/Views/CreateProjectView.swift`
- `packages/ios/NoteCove/Views/ProjectDetailView.swift`
- `packages/ios/NoteCove/Views/StateEditorView.swift`
- `packages/ios/NoteCove/Views/TypeEditorView.swift`
- `packages/ios/NoteCove/Views/KanbanBoardView.swift`
- `packages/ios/NoteCove/Views/BoardEditorView.swift`
- `packages/ios/NoteCove/Models/KanbanBoard.swift`

**Tests:**

- `packages/shared/src/ios-bridge/__tests__/task-operations.test.ts`
- `packages/ios/NoteCoveTests/TaskCRDTTests.swift`
- `packages/ios/NoteCoveUITests/TaskEditingUITests.swift`

### Modified Files (6):

**Shared:**

- `packages/shared/src/ios-bridge/index.ts` - Export task operations

**iOS:**

- `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift` - Add write operations
- `packages/ios/NoteCove/CRDT/CRDTManager+Projects.swift` - Add write operations
- `packages/ios/NoteCove/Views/TaskListView.swift` - Add creation UI
- `packages/ios/NoteCove/Views/TaskDetailView.swift` - Make editable, add attachments
- `packages/ios/NoteCove/Storage/ActivityLogger.swift` - Add task support

### Website Docs (2):

- `website/features/task-tracking.md` - Add iOS platform
- `website/platforms/ios.md` - Add task support

---

## Deferred Items

None - full feature parity with desktop is in scope.

---

## Plan Readiness

✅ **Plan is ready for implementation**

**Checklist**:

- [x] All missing bridge operations identified and added to plan
- [x] Offline behavior clarified (no special handling)
- [x] Task attachments added to scope
- [x] Design document compliance verified
- [x] Risk areas identified and mitigated
- [x] Test strategy confirmed (TDD)
- [x] File structure documented
- [x] Phases ordered correctly
- [x] Feedback loops identified

**Recommended Next Steps**:

1. User review and approve plan
2. Proceed to Phase 4: Implementation
3. Start with Phase 7A.0 (JavaScript Bridge Operations)
4. Follow TDD workflow throughout

---

## Notes for Implementation

### Key Patterns to Follow:

1. **CRDT Write Pattern** (from `CRDTManager+Notes.swift`):

   ```swift
   let seq = ActivityLogger.shared.getNextSequenceNumber(itemType: .task, itemId: taskId)
   try appendToLogFile(..., sequence: seq)
   ActivityLogger.shared.recordActivity(itemType: .task, itemId: taskId, sequenceNumber: seq)
   ```

2. **Directory Sharding** (from `ADR/storage/format-design.md`):

   ```swift
   // CORRECT: Single characters
   tasks/{taskId[0]}/{taskId[1]}/{taskId}/

   // INCORRECT: Multi-character prefixes
   tasks/{taskId[0:2]}/{taskId[2:4]}/{taskId}/
   ```

3. **Bridge Call Pattern**:
   ```swift
   let result = bridge.invokeMethod("updateTaskState", withArguments: [taskId, stateId])
   let updateBase64 = result["updateBase64"] as? String
   try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)
   ```

### Common Pitfalls to Avoid:

1. ❌ Don't create separate activity log for tasks - use existing `ActivityLogger`
2. ❌ Don't use multi-character sharding prefixes - use single chars
3. ❌ Don't forget to match sequence numbers between CRDT log and activity log
4. ❌ Don't skip TDD - write tests first
5. ❌ Don't create separate CRDT type for tasks - they're notes

---

**End of Critique**
