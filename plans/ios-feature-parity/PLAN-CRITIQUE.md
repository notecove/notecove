# Plan Critique - iOS Feature Parity

## Executive Summary

The plan is well-structured but needs adjustments for proper TDD workflow, earlier feedback loops, and better ordering. Overall grade: **B+** (very good, needs refinement)

---

## ✅ Strengths

1. **Code Reuse First** - Phase 1.1 correctly prioritizes moving shared logic to `packages/shared`
2. **Infrastructure Early** - SwiftLint and coverage gates set up before feature work
3. **Logical Dependencies** - Phases follow proper dependency order
4. **Comprehensive Scope** - All requested features covered
5. **CRDT Operations Exist** - Verified that `markDeleted()` and `markRestored()` exist in shared/src/crdt/note-doc.ts ✅

---

## 🔴 Critical Issues

### 1. **TDD Violation** - Tests Too Late

**Problem**: All testing deferred to Phase 9, violating CLAUDE.md TDD requirement

**CLAUDE.md Quote**:

> "Any time you are going to fix a bug (except for bugs in tests), add a test first. It obviously should fail at first -- this way you know you fixed the bug."
> "When implementing new features, add tests before implementing the feature"

**Fix Required**: Move tests into each feature phase using TDD workflow:

- Write failing tests FIRST
- Implement feature to make tests pass
- Run tests after implementation

### 2. **Feedback Loop Too Late** - No Early Device Testing

**Problem**: All features built before testing on simulators (Phase 9)

**Better Approach**: Test each major feature immediately after completion:

- After Phase 3 (paths): Test on iPhone/iPad simulators
- After Phase 4 (delete): Test delete workflow on both devices
- After Phase 5 (tags): Test tags panel on both devices
- After Phase 6 (maximize): Test on both layouts

**Why**: Catches layout/UX issues early, provides rapid feedback

### 3. **Missing Debug Tools**

**Problem**: No debug utilities for troubleshooting issues during development

**Needed**:

- Debug logging for path building (to verify folder traversal)
- Recently Deleted state inspector (to verify delete flag)
- Tag extraction tester (to verify regex matching)
- CRDT state dumper (to verify sync operations)

**Recommendation**: Add to Phase 1 as "Debug Utilities Setup"

---

## 🟡 Medium Priority Issues

### 4. **Database Schema Assumptions** - Need Verification

**Questions**:

- Where should "maximize editor" preference be stored?
  - Option 1: UserDefaults (iOS-specific, ephemeral)
  - Option 2: app_state table (syncs across devices)
  - Option 3: New preference table

**Recommendation**: Use UserDefaults for now (simpler, iOS-native), document as iOS-specific preference

### 5. **CI Before Each Commit** - Not Explicit Enough

**Current**: Phase 9.5 runs CI once
**Required**: CI before EVERY commit (per CLAUDE.md)

**Fix**: Add explicit reminder:

- Add "Run ci-local.sh" as final sub-task in each phase
- Emphasize in commit checklist

### 6. **Desktop Refactoring** - Unclear Scope

Phase 1.1 says "Update desktop to import from shared" but doesn't specify:

- Which files need updating?
- How to verify desktop still works?
- Should this be tested?

**Recommendation**: Expand Phase 1.1 to include:

- List of desktop files to update
- Run desktop tests after refactor
- Commit desktop refactor separately from iOS work

---

## 🟢 Minor Issues

### 7. **Icon Size Mapping** - Need Explicit Plan

Phase 2.1 lists iOS icon sizes but doesn't specify:

- Which desktop sizes map to which iOS sizes?
- How to generate missing sizes?
- Tool to use (sips, ImageMagick, online converter)?

**Recommendation**: Create icon size mapping table in Phase 2.1

### 8. **SwiftLint Rules** - No Baseline Defined

Phase 1.2 says "fix any existing violations" but doesn't specify:

- Which rules to enable initially?
- How to handle hundreds of violations?
- Should we start with minimal rules and expand?

**Recommendation**: Start with minimal SwiftLint config, expand incrementally

### 9. **Tags Panel Collapsible** - Implementation Detail Missing

Phase 5.2 says "Make collapsible with disclosure arrow" but doesn't specify:

- Default state (expanded/collapsed)?
- Persist state?
- Animation style?

**Recommendation**: Add implementation details to Phase 5.2

---

## 📋 Recommended Changes to Plan

### A. Restructure for TDD (CRITICAL)

**Move tests into feature phases**:

```markdown
## Phase 3: Note List Folder Path Display (0%)

### 3.1: Write Failing Tests 🟥 (TDD)

- [ ] 🟥 Write test: buildFolderPath with single folder
- [ ] 🟥 Write test: buildFolderPath with nested folders
- [ ] 🟥 Write test: getFolderPathForNote with SD name
- [ ] 🟥 Write test: getFolderPathForNote without SD name
- [ ] 🟥 Verify tests FAIL (no implementation yet)
- [ ] 🟥 Update PLAN.md

### 3.2: Data Layer 🟥

[existing tasks]

### 3.3: Path Display in NoteRowView 🟥

[existing tasks]

### 3.4: SD Name Display Logic 🟥

[existing tasks]

### 3.5: Verify Tests Pass 🟥 (TDD)

- [ ] 🟥 Run tests from 3.1
- [ ] 🟥 All tests should now PASS
- [ ] 🟥 Test on iPhone simulator
- [ ] 🟥 Test on iPad simulator
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md
```

**Repeat pattern for Phases 4, 5, 6, 7**.

### B. Add Debug Tools Phase

```markdown
## Phase 1.5: Debug Utilities 🟥

- [ ] 🟥 Add debug logging helper with log levels
- [ ] 🟥 Add PathBuilder debug printer (shows folder traversal)
- [ ] 🟥 Add Note state inspector (shows deleted flag, timestamps)
- [ ] 🟥 Add Tag extraction tester (paste text, see extracted tags)
- [ ] 🟥 Document debug utilities in DEBUGGING.md
- [ ] 🟥 Update PLAN.md
```

### C. Expand Phase 1.1 (Desktop Refactor)

```markdown
### 1.1: Move Shared Logic to packages/shared 🟥

#### 1.1.1: Add to Shared Package

- [ ] 🟥 Add constants to `packages/shared/src/database/types.ts`
  - RECENTLY_DELETED_FOLDER_ID = 'recently-deleted'
  - RECENTLY_DELETED_FOLDER_PREFIX = 'recently-deleted:'
  - getRecentlyDeletedFolderId(sdId?: string)
  - isRecentlyDeletedFolder(folderId: string)
- [ ] 🟥 Add utilities to `packages/shared/src/utils/folder-path.ts`
  - buildFolderPath(folderId, folders)
  - getFolderPathForNote(note, folders, sdName)
- [ ] 🟥 Add TypeScript tests for new utilities
- [ ] 🟥 Run shared package tests
- [ ] 🟥 Update PLAN.md

#### 1.1.2: Update Desktop to Use Shared Utilities

- [ ] 🟥 Update NotesListPanel.tsx to import buildFolderPath from shared
- [ ] 🟥 Update NotesListPanel.tsx to import getFolderPathForNote from shared
- [ ] 🟥 Update FolderTree.tsx to import recently-deleted constants
- [ ] 🟥 Remove local implementations from desktop
- [ ] 🟥 Run desktop tests: `pnpm --filter @notecove/desktop test`
- [ ] 🟥 Run desktop CI: `pnpm lint && pnpm typecheck && pnpm test`
- [ ] 🟥 Commit desktop refactor separately
- [ ] 🟥 Update PLAN.md
```

### D. Add Commit Reminders

Add to every phase:

```markdown
- [ ] 🟥 Run ci-local.sh before commit
- [ ] 🟥 Fix any failures
- [ ] 🟥 Update PLAN.md
```

---

## 🎯 Risks Re-Evaluated

### Original Risk: "CRDT delete operations may not exist"

**Status**: ✅ RESOLVED - `markDeleted()` and `markRestored()` exist in shared/src/crdt/note-doc.ts

### New Risk: "Desktop refactor might break existing functionality"

**Mitigation**: Test desktop thoroughly after Phase 1.1.2, commit separately from iOS work

### New Risk: "TDD adds time to implementation"

**Mitigation**: Worth it - prevents regressions, ensures correctness, required by CLAUDE.md

---

## 🏁 Final Recommendation

**Proceed with plan AFTER making these changes**:

1. ✅ Restructure Phases 3-7 for TDD (tests first, then implementation)
2. ✅ Add Phase 1.5 for debug utilities
3. ✅ Expand Phase 1.1 to include desktop refactor sub-phases
4. ✅ Add ci-local.sh reminder to every phase
5. ✅ Add simulator testing after each feature phase

**Once updated, the plan will be production-ready** 🚀

---

## Plan Completion Estimate

With TDD and proper testing:

- **11 phases** → **No time estimates per CLAUDE.md**
- Focus on correctness over speed
- Each feature fully tested before moving to next

**Quality over velocity** ✅
