# Questions - Round 1: Task Tracking iOS Support

## Scope Definition

Based on my exploration of the notecove-3 codebase, I found that:

### ✅ Already Implemented on iOS (Read-Only):

- **Models**: Complete Task and Project Swift models with all metadata
- **CRDT Integration**: Full read operations (loadTaskInfo, loadTaskState, loadProjectsInfo)
- **Database**: Complete schema with ProjectRecord, TaskRecord, sync tracking
- **Views**: TaskListView, TaskDetailView, ProjectListView (all read-only)
- **Sync**: ProjectsSyncManager syncs CRDT → Database for viewing

### ❌ Missing for Desktop Feature Parity:

- **Task Creation/Editing**: No UI to create or edit tasks from iOS
- **Write Operations**: No CRDT write operations (createTask, updateTask, etc.)
- **Project Management**: No UI to create/configure projects from iOS
- **Kanban View**: No KanbanBoardView implementation
- **Relationship Management**: No UI to add blockers, set parent tasks
- **Bidirectional Sync**: Changes made on desktop sync to iOS, but not vice versa

---

## Q1: Scope and Prioritization

The original Phase 7 plan was extensive and would take significant time. Given that you want "as much feature parity with desktop as we can," should I prioritize:

**Option A: Essential Editing First** (Recommended)

- Phase 7A: Task creation and editing (state, priority, type, color)
- Phase 7B: Relationship management (parent, blockers)
- Phase 7C: Project management
- Phase 7D: Kanban view
- Test and verify sync works bidirectionally at each phase

**Option B: Complete Original Plan**

- Implement everything from PLAN-PHASE-7.md at once
- Higher risk, longer time to first working feature

**Option C: Read-Only Enhancement**

- Just improve the existing read-only views
- Don't add editing capabilities yet
- Focus on better filtering, sorting, search

**My recommendation**: Option A - incremental implementation starting with task editing, which is the most important missing feature.

## Agree - A

## Q2: Architecture Confirmation

The current notecove-3 architecture differs significantly from the original notecove-2 plan:

### Current Architecture (notecove-3):

- iOS uses `CRDTManager` extensions that call bundled JavaScript (`ios-bridge-bundle.js`)
- Database-first: CRDT → SQLite cache → SwiftUI views observe database
- Sync is one-way (desktop → iOS)

### Original Plan Architecture (notecove-2):

- iOS would extend `NoteEditorBridge.swift` with async methods
- Direct bridge calls from ViewModels
- No mention of database caching layer

**Questions:**

1. Should I follow the current architecture (CRDTManager + database-first)?
2. Do write operations need to go through JavaScript bridge (like reads do)?
3. Should task edits be:
   - Written directly to CRDT via CRDTManager → sync to database → update views?
   - OR written to database → background sync to CRDT?

follow current architecture. writes should go through the bridge.
As for task edits, look at what we do with notes.

---

## Q3: Activity Logging

For notes, iOS logs activities when creating/editing. Should task operations also be logged?

Operations that would need logging:

- Create task
- Update task state
- Update task priority/type/color
- Set task parent
- Add/remove blocking relationships
- Delete/restore task

Should these:

- A) Use the same activity logging system as notes
- B) Have separate task-specific activity log
- C) Not be logged at all

A - with the exception that the type specifier in the activity log would be tasks instead of notes (or whatever the ADR says)

---

## Q4: UI Patterns

Looking at existing iOS note editing, what pattern should task editing follow?

**For Task Creation:**

- A) Modal sheet with form (like CreateProjectView might be if implemented)
- B) Navigate to new view with form
- C) In-place creation (like adding a quick note)

C

**For Task Editing:**

- A) Make TaskDetailView editable (toggle edit mode)
- B) Separate TaskEditView (push new view)
- C) Modal sheet editor

A

**My observation**: The existing TaskDetailView already has pickers for state/priority/type, but they might be display-only. Should I make them functional?

## yes

## Q5: Kanban Board Priority

The desktop has a full Kanban board (ProjectKanbanView + KanbanBoard). The original Phase 7 plan includes:

- KanbanBoardView with drag-and-drop
- Column-based state visualization
- Board configuration

**Questions:**

1. Should Kanban be in the initial scope, or deferred?
2. If included, should it support:
   - Drag-and-drop between columns (changes task state)
   - Swimlanes (grouping by priority, type, etc.)
   - Custom board configurations
3. Is the existing desktop Kanban implementation sufficient as a reference?

4. initial scope
5. all of the above
6. yes

---

## Q6: Project Management Scope

Projects are fully implemented on desktop with:

- Create/edit project name
- Configure states (name, color, isTerminal, order)
- Configure types (name, order)
- Configure Kanban boards
- Archive/restore projects

On iOS, only ProjectListView exists (read-only). Should I implement:

- A) Full project management (create, edit, configure states/types/boards)
- B) Just project creation (using defaults)
- C) Defer project management entirely (use desktop for setup)

A

**Note**: The original QUESTIONS-1.md from notecove-2 discussed slug prefix validation, which is already implemented in `project-types.ts`:

- Lowercase, max 10 chars, alphanumeric+underscore only

---

## Q7: Conflict Resolution

When iOS makes changes that conflict with desktop changes (e.g., both change task state):

**Current behavior for notes**: (Need to verify)

- Last-write-wins via CRDT?
- User prompted to resolve?
- Automatic merge?

That's my understanding

**For tasks, should conflicts**:

- A) Use same resolution as notes
- B) Have special task-specific logic
- C) Be surfaced to user with UI to resolve

A

---

## Q8: Testing Strategy

The original plan includes extensive XCTest UI tests. Given the current implementation:

**Unit Tests:**

- Test CRDTManager write operations
- Test database operations (create, update, sync)
- Test Swift model serialization/deserialization

**UI Tests:**

- Test task creation flow
- Test task editing (state, priority, type)
- Test relationship management
- Test Kanban drag-and-drop (if implemented)

**E2E Tests:**

- Test bidirectional sync (create on iOS → syncs to desktop)
- Test conflict scenarios

Should I write tests:

- A) TDD style (write test first, then implement)
- B) After implementation
- C) Mix (unit tests first, UI tests after)

## A

## Q9: Relevant Design Documents

Based on Phase 1 requirements, I should identify relevant ADRs:

**Potentially Relevant:**

- `ADR/storage/` - Storage format, CRDT architecture, sync
- `ADR/testing/` - Testing strategies for iOS

**Questions:**

1. Are there ADRs specific to task/project design?
   I don't believe so, but look at the index to be sure

2. Should I review the storage ADRs before implementing write operations?

yes!

3. Are there conventions for iOS CRDT operations I should follow?

Just follow what you see for note CRDT operations.

---

## Q10: Website Documentation

The original plan notes this is a "significant new feature" for website docs.

**Current status**: (Need to verify)

- Desktop tasks/projects documented?
- iOS platform page exists?

**Questions:**

1. Should Phase 7 include updating website docs to note iOS task support?
2. Should it be marked as:
   - "Full support" if we implement everything
   - "View-only" if we only implement partial editing
   - "Coming soon" if we defer some features

## Yes it should update the deocs and marked as Full support, as that's what we'll do

## Q11: Comments on Tasks

The original QUESTIONS-1.md mentioned:

> "As for comments on tasks, I think rather than the way comments on notes work, this would be more like a discussion below the task content body. Like what Jira does."

**Questions:**

1. Are comments already implemented on desktop for tasks?
   yes

2. If so, what's the current pattern?
   look at what's there -- I believe they're stored as they are in notes - but don't believe me, check.

3. Should iOS support adding comments, or just viewing them?
   adding

Looking at TaskDetailView, there's a "Comments" section with CommentRowView. Are comments:

- Implemented in CRDT already?
- Just a placeholder UI?

They should be in crdt already, but check - I think I've tested them, but there's a chance I've overlooked it

---

## Q12: Verification Strategy

Per Phase 1 requirements, I should determine verification strategy:

**Automated Testing:**
| Strategy | Tests | Feasibility |
|----------|-------|-------------|
| Unit Tests | CRDTManager operations, database ops | ✅ High |
| XCTest UI | Task creation, editing, navigation | ✅ High |
| Sync Tests | Bidirectional sync verification | ⚠️ Medium (needs desktop+iOS) |

**Manual Verification:**
| Check | Why Manual? |
|-------|-------------|
| Visual layout on different iOS devices | Screen sizes vary |
| Accessibility (VoiceOver) | Requires human testing |
| Performance with large task lists | Stress testing |

**Questions:**

1. Should I include Playwright E2E tests that test iOS WebView integration?
   Yes

2. How should I verify bidirectional sync? (Run both desktop and iOS simultaneously?)
   Yes, run both simultaneously

---

## Summary

**Key Decision Points:**

1. **Scope**: Essential editing first vs. complete implementation?
2. **Architecture**: Follow current CRDTManager pattern?
3. **Priority**: Task editing → relationships → projects → Kanban?
4. **Testing**: TDD with unit tests, UI tests after implementation?
5. **Kanban**: Include in initial scope or defer?
6. **Project Management**: Full implementation or defer?

**Recommended Approach:**
Start with Phase 7A (task editing) using TDD:

1. Write CRDTManager write operations with unit tests
2. Implement create/edit UI
3. Test bidirectional sync
4. Then move to Phase 7B (relationships), etc.

This gets iOS to useful feature parity quickly while minimizing risk.
