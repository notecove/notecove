# Plan Critique - Staff Engineer Review

**Date:** 2026-02-09
**Reviewer:** Claude (Staff Engineer perspective)

---

## Executive Summary

The plan is **well-structured and comprehensive**, covering all major aspects of the feature. However, there are several ordering issues, missing dependencies, and opportunities to get to testable functionality faster.

**Overall Assessment:** ✅ Solid plan with minor improvements needed

**Key Recommendations:**

1. Reorder phases to enable earlier testing
2. Add explicit debug tooling phase
3. Split database migration from list view implementation
4. Add ADR compliance check for window management

---

## Detailed Review

### 1. Ordering Issues

#### Issue: Database schema change delayed until Phase 5

**Current order:**

```
Phase 2: Window Infrastructure
Phase 3: Project Window UI
Phase 4: Main Window Changes
Phase 5: List View → Database migration here
```

**Problem:** We can't test list view until Phase 5, but we could test window management much earlier if we decouple it.

**Recommended change:**

```
Phase 2: Window Infrastructure
Phase 3: Database Migration (list positions)
Phase 4: Project Window UI (with both Kanban and List)
Phase 5: Main Window Changes
Phase 6: List View Polish & Auto-Sort
```

**Rationale:**

- Database schema changes should happen early (easier to fix migration issues)
- Enables earlier integration testing of list view basics
- Phase 4 can implement basic list view (even without drag-reorder)
- Phase 6 adds polish (drag-reorder, auto-sort)

#### Issue: No early integration point

**Current plan:** Build window infrastructure → UI → main window changes → list view → testing

**Problem:** Can't really test the integration until Phase 4-5, which is late.

**Recommended approach:**
Add an early integration checkpoint after Phase 3:

- Phase 3.5: "Integration Spike" - Wire up basic flow end-to-end
  - Click project → window opens → shows Kanban
  - Manual test only, no polish
  - Validates architecture before building more

**Rationale:** Fail fast if architecture is wrong

---

### 2. Debug Tooling

#### Missing: Debug tools for window state

**Observation:** Plan has no mention of debug tooling for:

- Viewing open windows state
- Inspecting window persistence
- Manually triggering window operations

**Recommendation:** Add Phase 2.5: Debug Tooling

- [ ] Add DevTools menu item: "Project Windows" → shows all open windows
- [ ] Add IPC debug commands: listProjectWindows, dumpWindowState
- [ ] Add to tools/project-window-debug.cjs (similar to task-debug.cjs)

**Rationale:**

- When window state gets corrupt, we need visibility
- Easier to debug issues during development
- Useful for user support later

---

### 3. Dependencies & Ordering

#### Dependency Analysis

```
Phase 1: Plan Audit ✅
    ↓
Phase 2: Window Infrastructure
    ├─ 2.1: Window State Management
    ├─ 2.2: Window Creation & Lifecycle
    ├─ 2.3: Window State Persistence
    └─ 2.4: IPC Protocol
    ↓
[SUGGESTED: Phase 2.5: Debug Tooling]
    ↓
[SUGGESTED: Phase 3: Database Migration]
    ↓
Phase 3/4: Project Window UI
    ├─ 3.1: ProjectWindow Component (needs 2.4)
    ├─ 3.2: Empty State
    ├─ 3.3: View Mode Persistence (needs 2.3)
    └─ 3.4: Integration with App.tsx
    ↓
[SUGGESTED: Phase 3.5: Integration Spike]
    ↓
Phase 4/5: Main Window Changes
    ├─ 4.1: Update ProjectsSection (needs 2.4)
    ├─ 4.2: Remove Middle Pane Rendering (needs 3.4)
    ├─ 4.3: Focus Window on Duplicate Click (needs 2.1)
    └─ 4.4: Window State Sync (needs 2.4)
    ↓
Phase 5/6: List View Implementation
    ├─ 5.1: List View Data Layer (needs Phase 3 migration)
    ├─ 5.2: TaskListView Component
    ├─ 5.3: Enhanced Task Card
    ├─ 5.4: Auto-Sort Completed (needs 5.1, 5.2)
    └─ 5.5: List View Integration (needs 3.1)
    ↓
Phase 6/7: Testing & Polish
    ↓
Phase 7/8: Documentation
```

**Ordering looks good overall**, with suggested additions.

---

### 4. Feedback Loop (Interactive Testing)

#### Current approach: Build everything → test at end

**Concern:** Phase 6 is first mention of E2E tests

**Recommendation:** Add E2E tests incrementally:

- Phase 3 (Project Window UI): Add basic window open test
- Phase 4 (Main Window): Add focus/deselect tests
- Phase 5 (List View): Add reorder tests
- Phase 6: Complete E2E coverage

**Rationale:**

- Earlier feedback on test infrastructure issues
- Easier to debug failing tests with smaller changes
- Validates architecture progressively

---

### 5. Risk Assessment Review

#### Identified Risks (from plan):

| Risk                                 | Plan's Mitigation           | Critique                        |
| ------------------------------------ | --------------------------- | ------------------------------- |
| Window position bugs (multi-monitor) | Manual testing              | ✅ Adequate                     |
| Memory leaks (many windows)          | Proper cleanup, testing     | ✅ Good, add monitoring         |
| Race conditions (window state sync)  | Careful IPC ordering, tests | ⚠️ Need explicit ordering rules |
| List view performance (large lists)  | Virtual scrolling if needed | ✅ Reasonable                   |

#### Additional Risks Not Mentioned:

1. **Database migration failure** (Medium likelihood, High impact)
   - **Mitigation:** Add migration rollback, test on copy of DB first

2. **Window state corruption** (Low likelihood, Medium impact)
   - **Mitigation:** Add state validation, reset-to-defaults option

3. **Existing E2E tests break** (High likelihood, Low impact)
   - **Mitigation:** Already noted, but should fix in Phase 4, not Phase 6

4. **IPC event ordering issues** (Medium likelihood, Medium impact)
   - **Mitigation:** Document event order guarantees, add sequence diagrams

---

### 6. Design Document Compliance

#### Plan mentions:

> **IPC Protocol** (`ADR/integration/ipc-protocol.md`)
>
> - Compliance: Will follow existing patterns

**Critique:** ✅ Good, but should add:

- [ ] Read ADR/integration/ipc-protocol.md before Phase 2.4
- [ ] Verify window management IPC follows same patterns
- [ ] Document any new patterns in ADR

#### Plan doesn't mention:

**Window Management ADR**

- Should we create `ADR/architecture/window-management.md`?
- Documents: Window lifecycle, state persistence strategy, IPC protocol
- Rationale: Future features may need similar patterns (floating panels, etc.)

**Recommendation:** Add to Phase 2:

- [ ] 2.5: Create ADR for window management patterns

---

### 7. Missing Items

#### Nice-to-haves (not critical):

1. **Window Menu Integration**
   - Add "Window" menu with list of open project windows
   - Click to focus window
   - Standard desktop app pattern

2. **Keyboard Shortcuts**
   - Cmd+1, Cmd+2, etc. to switch between project windows
   - Cmd+W to close window
   - Plan mentions this in Phase 6.4 but defers details

3. **Window Indicators**
   - Notification when task completes in background window
   - Dock badge count for tasks across all windows (macOS)

**Recommendation:** Defer to post-MVP, but document in "Future Enhancements" section

---

### 8. Testing Strategy Review

#### Current strategy (from VERIFICATION.md):

✅ E2E tests for window lifecycle
✅ Unit tests for components
✅ Manual testing for multi-monitor, accessibility

**Critique:** ✅ Comprehensive and appropriate

**Suggestions:**

1. Add regression tests for existing Kanban behavior (ensure no breakage)
2. Add performance benchmarks (window open latency, reorder latency)
3. Consider visual regression tests (Percy/Chromatic) for new components

---

### 9. Technical Decisions Review

#### Position Storage Strategy

> List view positions stored in SQLite only (not in CRDT)
> Rationale: Positions are user-preference, not data

**Critique:** ⚠️ **Questionable decision**

**Concerns:**

1. User has different task ordering on desktop vs mobile (confusing)
2. Can't sync backlog priorities across devices
3. Inconsistent with note ordering (notes order likely syncs via CRDT folder order)

**Alternative:** Store positions in CRDT with conflict resolution

- Last-write-wins per-task
- User can see "last reordered by X" if conflicts
- More complex, but better UX

**Recommendation:**

- **For MVP:** Keep plan's approach (SQLite only) - simpler, faster
- **For future:** Add CRDT sync with conflict UI - better UX
- Document this trade-off explicitly in PLAN.md

#### Window URL Strategy

> URL: `index.html?projectWindow=<projectId>`
> Rationale: Simpler than separate HTML file

**Critique:** ✅ **Good decision**

**Validation:**

- Reuses all React setup, themes, etc.
- Easy to debug (same dev tools)
- Conditional rendering in App.tsx is clean

**Alternative considered:** Separate HTML entry point

- More complex build setup
- Code duplication
- Not worth it

**Verdict:** ✅ Stick with plan's approach

---

### 10. Completeness Check

#### Is anything missing?

**Checklist:**

- ✅ Window creation
- ✅ Window lifecycle
- ✅ State persistence
- ✅ IPC protocol
- ✅ Main window changes
- ✅ List view implementation
- ✅ Drag-reorder
- ✅ Auto-sort completed
- ✅ Testing strategy
- ✅ Documentation

**Missing:**

- ⚠️ **Error handling**: What if project doesn't exist? What if window creation fails?
- ⚠️ **Loading states**: Window shows spinner while loading project data?
- ⚠️ **Empty states**: What if project has no tasks?

**Recommendation:** Add to Phase 3 (Project Window UI):

- [ ] 3.6: Error & Loading States
  - [ ] Show loading spinner while fetching project
  - [ ] Show error message if project not found
  - [ ] Show empty state if no tasks in project

---

## Recommended Changes Summary

### Critical (Fix Before Implementation)

1. **Reorder Phases:**
   - Move database migration earlier (Phase 3)
   - Add integration spike (Phase 3.5)
   - Rename subsequent phases

2. **Add Missing Items:**
   - Phase 2.5: Debug Tooling
   - Phase 3.6: Error & Loading States

3. **Clarify Trade-offs:**
   - Document position storage decision (SQLite vs CRDT)
   - Add future enhancement note for CRDT sync

### Nice-to-have (Can Defer)

1. **Add ADR:**
   - Create ADR for window management patterns

2. **Incremental Testing:**
   - Add E2E tests progressively (Phases 3, 4, 5)

3. **Future Enhancements Section:**
   - Window menu integration
   - Keyboard shortcuts
   - Window indicators/notifications

---

## Updated Phase Order Recommendation

```
Phase 1: Plan Audit ✅ COMPLETE

Phase 2: Window Management Infrastructure
  2.1: Window State Management
  2.2: Window Creation & Lifecycle
  2.3: Window State Persistence
  2.4: IPC Protocol
  2.5: Debug Tooling
  2.6: Create Window Management ADR

Phase 3: Database Migration
  3.1: Extend schema for list positions
  3.2: Extend BoardRepository
  3.3: Add IPC methods
  3.4: Migration tests

Phase 4: Project Window UI
  4.1: ProjectWindow Component
  4.2: Empty State (Right Pane)
  4.3: View Mode Persistence
  4.4: Integration with App.tsx
  4.5: Basic List View (read-only, no drag)
  4.6: Error & Loading States
  4.7: Basic E2E test (window opens)

Phase 4.5: Integration Spike
  - Manual end-to-end test
  - Validate architecture
  - Fix major issues before proceeding

Phase 5: Main Window Behavior Changes
  5.1: Update ProjectsSection Click Handler
  5.2: Remove Middle Pane Project Rendering
  5.3: Focus Window on Duplicate Click
  5.4: Window State Sync
  5.5: Update existing E2E tests
  5.6: E2E tests for focus/deselect

Phase 6: List View Polish
  6.1: Drag-to-reorder
  6.2: Enhanced Task Cards
  6.3: Auto-Sort Completed Items
  6.4: E2E tests for reorder/auto-sort

Phase 7: Testing & Polish
  7.1: Complete E2E test coverage
  7.2: Unit test completion
  7.3: Manual testing checklist
  7.4: Edge cases & polish

Phase 8: Documentation
  8.1: Update task tracking docs
  8.2: Update feature list
```

---

## Conclusion

The plan is **solid and comprehensive**. With the recommended reordering and additions:

✅ **Strengths:**

- Comprehensive coverage of requirements
- Good risk assessment
- Clear verification strategy
- Proper dependency tracking

⚠️ **Areas for Improvement:**

- Reorder phases for earlier feedback
- Add debug tooling
- Add error/loading states
- Document technical trade-offs

**Recommendation:** Make the critical changes (reordering, debug tooling, error states), then proceed with implementation. Nice-to-haves can be deferred.

**Overall Grade:** A- (would be A+ with critical changes)
