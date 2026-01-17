# iOS Feature Parity - Planning Summary

## ✅ Phase 1: Analysis - COMPLETE

- Explored iOS and desktop codebases
- Identified reusable components
- Documented current state

## ✅ Phase 2: Questions - COMPLETE

- Created QUESTIONS-1.md (10 major areas)
- User provided answers
- Created QUESTIONS-2.md (3 follow-ups)
- All questions answered

## ✅ Phase 3: Plan Critique - COMPLETE

- Created PLAN-CRITIQUE.md with staff engineer review
- Identified critical issues (TDD, feedback loops, code reuse)
- Updated PLAN.md with improvements

---

## Key Plan Improvements Made

### 1. **Code Reuse Priority** ✅

- Phase 1.1 moves shared logic to `packages/shared` FIRST
- iOS will reuse:
  - `extractTags()` from shared (already exists)
  - Folder path building utilities (will be moved)
  - Recently Deleted constants (will be added)
  - CRDT `markDeleted()` and `markRestored()` methods (already exist)

### 2. **TDD Workflow** ✅

- Each feature phase (3-7) now starts with "Write Failing Tests"
- Implement feature to make tests pass
- Verify tests pass and test on devices
- Follows CLAUDE.md requirement for test-first development

### 3. **Early Feedback Loops** ✅

- Device testing after EACH feature phase (not deferred to end)
- iPhone and iPad simulators tested after every major feature
- Catches UI/layout issues early

### 4. **Debug Utilities** ✅

- New Phase 1.5 adds debug tools:
  - Debug logging helper
  - Path builder debug printer
  - Note state inspector
  - Tag extraction tester

### 5. **Desktop Refactor Separated** ✅

- Phase 1.1 split into:
  - 1.1.1: Add utilities to shared package
  - 1.1.2: Update desktop to use shared utilities
- Desktop changes tested and committed separately

### 6. **CI Before Every Commit** ✅

- `ci-local.sh` runs after each feature phase
- Final CI check before commit in Phase 11
- Includes coverage verification

---

## Implementation Phases

| Phase | Focus                       | Key Deliverables                                   |
| ----- | --------------------------- | -------------------------------------------------- |
| 1     | Foundation & Infrastructure | Shared utilities, SwiftLint, coverage, debug tools |
| 2     | App Icon                    | iOS icon assets from desktop                       |
| 3     | Note List Paths             | Display folder paths below note titles             |
| 4     | Delete & Recently Deleted   | Full delete workflow with virtual folder           |
| 5     | Tags Panel                  | Bottom of sidebar with include/exclude filtering   |
| 6     | Maximize Editor             | Toggle button to hide sidebar/list                 |
| 7     | Editor Breadcrumb           | Tappable path navigation in header                 |
| 8     | Create in Folder            | Verify/fix folder context on creation              |
| 9     | Integration Testing         | Cross-feature tests, E2E workflows, performance    |
| 10    | Documentation               | Website docs, code comments                        |
| 11    | Final Review                | Code review, smoke tests, commit                   |

---

## Code Reuse Strategy

### Shared Utilities (packages/shared)

```typescript
// Phase 1.1 will add these:
export const RECENTLY_DELETED_FOLDER_ID = 'recently-deleted';
export const RECENTLY_DELETED_FOLDER_PREFIX = 'recently-deleted:';
export function getRecentlyDeletedFolderId(sdId?: string): string;
export function isRecentlyDeletedFolder(folderId: string): boolean;
export function buildFolderPath(folderId, folders): string;
export function getFolderPathForNote(note, folders, sdName): string | null;

// Already exists:
export function extractTags(text: string): string[];
```

### CRDT Operations (packages/shared/src/crdt/note-doc.ts)

```typescript
// Already exists - iOS will reuse:
markDeleted(): void
markRestored(): void
```

### Swift Bridges (Phase 1.4)

```swift
// iOS will create wrappers:
func extractTags(_ text: String) -> [String]
func buildFolderPath(_ folderId: String, folders: [Folder]) -> String
func getFolderPathForNote(_ note: Note, folders: [Folder], sdName: String?) -> String?
```

---

## Testing Strategy

### Unit Tests (Per Feature)

- Phases 3-7 each include TDD tests
- Tests written BEFORE implementation
- Verify tests fail, then pass after implementation

### Integration Tests (Phase 9)

- Cross-feature workflows
- End-to-end user scenarios
- Performance with large datasets
- Edge cases (deep nesting, many tags, etc.)

### Coverage Gates

- Minimum threshold set in Phase 1.3
- Verified before every commit
- Prevents regressions

---

## Risks & Mitigations

| Risk                                           | Mitigation                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| Desktop refactor breaks existing functionality | Test desktop thoroughly in Phase 1.1.2, commit separately                   |
| TDD adds time                                  | Worth it - ensures correctness, prevents regressions, required by CLAUDE.md |
| SwiftLint finds hundreds of violations         | Start with minimal config, fix incrementally                                |
| Icon sizes don't map perfectly                 | Use image resizing tool or generate from 1024x1024 source                   |
| Tags panel doesn't fit on iPhone               | Made collapsible by default, user expands if needed                         |

---

## Next Steps

✅ Phase 1-3 Complete (Analysis, Questions, Critique)
🚀 **Ready for Phase 4: Implementation**

User should say **"continue"** to begin Phase 4 (Implementation).

---

## Documents

- [PROMPT.md](./PROMPT.md) - Original feature request
- [QUESTIONS-1.md](./QUESTIONS-1.md) - Initial questions (answered)
- [QUESTIONS-2.md](./QUESTIONS-2.md) - Follow-up questions (answered)
- [PLAN-CRITIQUE.md](./PLAN-CRITIQUE.md) - Staff engineer review
- [PLAN.md](./PLAN.md) - Detailed implementation plan ⭐
- [SUMMARY.md](./SUMMARY.md) - This document

---

**Plan Status**: ✅ FINALIZED AND READY FOR IMPLEMENTATION
