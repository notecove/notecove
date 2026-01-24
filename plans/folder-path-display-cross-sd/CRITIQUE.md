# Plan Critique - Staff Engineer Review

## Critical Issues Found

### 1. TDD Ordering Violation ❌

**Problem:** The current plan violates TDD principles from CLAUDE.md:

- Phase 1: Creates context (implementation)
- Phase 2: Writes ONE test for NotesListPanel
- Phase 3: Writes tests for context AFTER it's implemented

**CLAUDE.md Requirement:**

> "Fixing bugs I report: Write FAILING test first → Fix bug → Test passes"

**Impact:** We're implementing infrastructure before writing tests for it, which defeats the purpose of TDD.

**Resolution Needed:** Reorder to follow proper TDD cycle.

---

### 2. Test Dependencies ❌

**Problem:** Phase 2.1 attempts to write a test for NotesListPanel that uses the context, but the context doesn't exist yet. The test won't compile.

**Resolution:** Either:

- Write the test to fail with the CURRENT implementation (mocking what it should do)
- Or create a minimal context shell first, then write tests

---

### 3. Delayed Feedback Loop ⚠️

**Problem:** Manual testing doesn't happen until Phase 6, after:

- Context is created
- NotesListPanel is updated
- All tests are written
- CI is run

**Risk:** If there's a fundamental issue with the approach, we won't discover it until very late.

**Better Approach:** Enable manual testing/verification much earlier in the process.

---

### 4. Missing: Runtime SD/Folder Changes 🤔

**Question:** What happens when:

- User creates a new SD while the app is running?
- User renames an SD?
- User creates/deletes/renames a folder?
- User switches between different storage directories?

**Current Plan:** Context loads data on mount, but doesn't handle updates.

**iOS Reference:** iOS loads folder data in `loadFolderData()` but I don't see evidence of refresh on changes.

**Options:**

- Add event listeners for SD/folder changes to context
- Add manual `refresh()` method (already in plan)
- Accept stale data until app restart
- Investigate what happens in practice (might not be an issue)

---

### 5. Missing: Performance Considerations 🤔

**Question:** What if user has:

- 50 storage directories?
- 1000+ folders across all SDs?

**Current Plan:** Loads all data on mount and keeps in memory.

**iOS Approach:** Loads all folder data once (lines 880-889 in NoteListView.swift).

**Assessment:** Probably fine since iOS does it, but should we:

- Add performance metrics/logging?
- Lazy load folders per-SD on demand?
- Implement virtual scrolling if folder lists get huge?

**Decision:** Monitor in testing, optimize if needed (don't over-engineer).

---

### 6. Missing: Context Refresh Strategy 🤔

**Question:** When should the context refresh its data?

- On app mount only?
- When user performs certain actions?
- After creating/renaming/deleting SDs or folders?
- On window focus?

**Current Plan:** Has a `refresh()` method but doesn't specify when it's called.

**Recommendation:** Start simple (load on mount), add refresh hooks if needed based on testing.

---

### 7. Error Handling Coverage ⚠️

**Question:** What happens if:

- `sd.list()` fails?
- `folder.listAll()` fails?
- One SD is corrupted but others are fine?

**Current Plan:** Has error state in context, but how does it surface to user?

**Recommendation:**

- Context stores error state
- Components can choose how to handle (graceful degradation vs error message)
- At minimum: log errors and show "Unknown SD" as fallback

---

## Proposed Revised Plan

### Better TDD Order:

1. **Write Integration Test First** (demonstrates bug)
   - Create test showing cross-SD search results display folder IDs
   - Test should FAIL with current implementation
   - This proves we're fixing a real bug

2. **Create Context Shell** (minimal implementation)
   - Create context file with types and empty implementation
   - Just enough to make tests compilable
   - Don't implement logic yet

3. **Write Context Unit Tests** (TDD for infrastructure)
   - Write tests for all context functionality
   - Tests should FAIL initially
   - Covers: loading data, getSdName, getFolders, error handling, etc.

4. **Implement Context** (make unit tests pass)
   - Implement full context logic
   - Unit tests should now PASS

5. **Update NotesListPanel** (fix the bug)
   - Use context in getNoteFolderPath()
   - Integration test should now PASS

6. **Manual Testing** (verify interactively)
   - Test with real data
   - Catch any issues tests missed

7. **Verify Other Components** (no regressions)

8. **Run Full CI Suite**

9. **Verify iOS**

10. **Commit**

### Feedback Loop Improvement:

- Enable manual testing BEFORE full CI (moved to Phase 6)
- Can test incrementally as each piece is implemented
- Integration test provides continuous feedback

### Debug Tools:

- Add console logging in context for load events
- Log SD/folder counts when data is loaded
- Log any errors during loading
- These help diagnose issues during development

### Risk Mitigation:

- Start with simple approach (load on mount)
- Add refresh capability but don't over-engineer
- Graceful degradation if SD names missing (show ID as fallback)
- Monitor performance during testing

---

## Next Steps

See [QUESTIONS-2.md](./QUESTIONS-2.md) for architectural questions that need resolution before finalizing the revised plan.
