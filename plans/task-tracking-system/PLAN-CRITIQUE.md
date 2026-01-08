# Plan Critique - Task Tracking System

## User Feedback (from inline XX comments)

### Changes Required

1. **Task states should be user-definable** with display colors associated (Phase 1)
   - Impact: Need a state configuration system, not just an enum
   - Add to Phase 1: State definition CRDT in project

2. **Reuse existing UUID encoding** - don't reimplement (Phase 1)
   - Action: Find existing implementation, use it
   - If multiple exist, refactor to commonize

3. **Unique prefix can change over time** as more tasks are added (Phase 1)
   - Impact: Display logic must recalculate prefix on demand
   - Don't cache the unique prefix

4. **Ready query should be scoped to current project** with other filter options (Phase 2)
   - Action: Add `--project` filter to ready query

5. **Task detail view should show created/modified timestamps** (Phase 3)
   - These should be filterable in views (folder, kanban)
   - Action: Add to detail view and filter options

6. **Task editor is the note editor** with real-time collaboration (Phase 3)
   - Already stated, but emphasize: same Yjs-backed TipTap editor

7. **CLI: Single `notecove task change` command** instead of many (Phase 6)
   - Replaces: status shortcuts, block/unblock, parent/unparent, discovered commands
   - Format: `notecove task change <slug> [--state X] [--blocks add:Y] [--parent Z] [--priority N] ...`
   - Cleaner, more unix-like

8. **No project mutation from CLI** (Phase 6)
   - Remove: `notecove project create`, `notecove project delete`
   - Keep: `notecove project list`, `notecove project show`

9. **E2E tests required for all UI** (All phases with UI)
   - Desktop: Playwright tests
   - iOS: XCTest UI tests
   - Add E2E test items to Phases 3, 4, 7, 8

---

## Staff Engineer Review

### Ordering Issues

**Problem: Phase 1.3 (Slug System) depends on knowing existing slugs**

- To calculate unique prefix, we need to query existing task slugs in the project
- This requires the database schema (Phase 1.4) and task repository (Phase 2.1)
- **Fix**: Move unique prefix calculation to Phase 2.1, keep slug parsing in Phase 1.3

**Problem: Phase 4 (Kanban) boards store in project CRDT**

- But Phase 1.2 defines project CRDT before kanban board structure is defined
- **Fix**: Phase 1.2 should define an extensible project CRDT structure, or Kanban data model (4.1) should inform 1.2

### Feedback Loop Optimization

**Good**: Phase 2 (Core Task System) before Phase 3 (Views)

- We can test CRUD via unit tests before UI exists

**Suggestion: Add debug tooling early**

- Add CLI-like debug tool in Phase 2 for manual testing before Phase 5
- Or: Pull forward a minimal CLI (create/list tasks) to Phase 2

**Suggestion: Phase 3 should be testable incrementally**

- Task card → Task detail → Comments (in order)
- Each step should be visually verifiable

### Missing Items

1. **Task search/FTS** - Tasks need to be searchable like notes
   - Add FTS entries for tasks in Phase 1.4
   - Add search UI in Phase 3

2. **Project UI** - How do users create/manage projects on desktop?
   - Add project management UI to Phase 3 or 4

3. **State configuration UI** - If states are user-definable, need UI
   - Add to Phase 4 (project settings) or Phase 3

4. **Keyboard shortcuts** - Task views need keyboard navigation
   - Add to Phase 3 and 4

5. **Undo/redo for task changes** - Consider adding

### Risk Assessment Additions

| Risk                                        | Likelihood | Impact | Mitigation                                                       |
| ------------------------------------------- | ---------- | ------ | ---------------------------------------------------------------- |
| User-defined states complexity              | Medium     | Medium | Start with default states, make customization optional           |
| E2E test flakiness                          | High       | Medium | Use robust selectors, add retries, run in CI                     |
| Real-time collab conflicts in task metadata | Low        | Medium | Task metadata changes are infrequent, last-write-wins acceptable |

### Architectural Concerns

**State machine for tasks**: With user-defined states, do we need transition rules?

- For now: No rules, any state can transition to any other
- Future: Could add optional transition rules per project

**Kanban custom columns**: How does column assignment persist?

- Need a field in task metadata for custom column assignment (not just state)
- Or: Columns can have filters that determine membership
- **Recommendation**: Filters per column is more flexible

---

## Questions for User

### Q1: State Configuration Scope

User-definable states - where does this configuration live?

- A) Per-project (each project has its own states)
- B) Per-SD (shared across projects in same SD)
- C) Profile-level (all SDs share states)

My recommendation: A (per-project) - most flexible, matches JIRA/Linear behavior.

Agree, A

### Q2: Default States

When creating a new project, should it come with:

- A) The 6 default states (TRIAGE, SCHEDULED, etc.)
- B) Empty, user must define all states
- C) Minimal defaults (TODO, DOING, DONE) with option to customize

C

### Q3: Debug Tooling Priority

Should I add a minimal debug CLI in Phase 2 (before full CLI in Phase 5-6)?

- Useful for testing without full CLI infrastructure
- Could be a simple script in `tools/`

YES

### Q4: Project Management UI Location

Where should project create/edit UI live?

- A) Sidebar (like folders)
- B) Settings panel
- C) Dedicated "Projects" section

## Thinking B

## Proposed Plan Updates

Based on this critique, here are the changes I'll make to PLAN.md:

### Phase 1 Updates

- 1.1: Add user-definable state configuration (per-project)
- 1.2: Include kanban board structure in project CRDT (forward reference)
- 1.3: Remove UUID encoding implementation (reuse existing)
- 1.3: Note that unique prefix is calculated on-demand
- 1.4: Add task FTS table

### Phase 2 Updates

- 2.1: Move unique prefix calculation here
- 2.3: Scope ready query to project

### Phase 3 Updates

- 3.2: Add created/modified timestamps
- 3.2: Emphasize real-time collaboration
- Add: Project management UI
- Add: State configuration UI (or defer to Phase 4)
- Add: E2E tests for all components

### Phase 4 Updates

- 4.1: Define how custom columns work (filter-based membership)
- Add: E2E tests

### Phase 6 Updates

- Remove 6.2 status shortcuts (keep just `notecove task change`)
- Remove 6.5 (relationship commands merged into change)
- Remove 6.6 (comment command stays separate - it's a different operation)
- 6.7: Remove create/delete, keep list/show only

### Phase 7 Updates

- Add: E2E (XCTest UI) tests

### Phase 8 Updates

- Add: E2E tests

---

Please answer the questions above, then I'll finalize the plan.
