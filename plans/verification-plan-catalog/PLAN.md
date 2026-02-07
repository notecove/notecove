# Feature Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Decisions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Create a testing strategy catalog in `ADR/testing/` that documents existing and potential verification strategies. Update the `/feature` command to include a verification plan dialogue. Formalize CRDT inspection patterns into a reusable utility. Goal: minimize manual user verification by automating wherever possible.

---

## Tasks

### Phase 1: Foundation - Testing Strategy Catalog

- [x] 🟩 **Step 1: Create ADR/testing/ structure**
  - [x] 🟩 Create `ADR/testing/` directory
  - [x] 🟩 Create `ADR/testing/README.md` with index (following ADR/README.md pattern)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Document existing strategies (except crdt-inspection)**
  - [x] 🟩 Create `ADR/testing/unit-tests.md` - Jest unit tests with mocks
  - [x] 🟩 Create `ADR/testing/e2e-playwright.md` - Playwright E2E testing
  - [x] 🟩 Create `ADR/testing/multi-instance.md` - Two Electron instances testing
  - [x] 🟩 Create `ADR/testing/sloppy-sync.md` - FileSyncSimulator for unreliable sync
  - [x] 🟩 Create `ADR/testing/ios-testing.md` - iOS XCTest unit and UI tests
  - [x] 🟩 Update README.md index with entries so far
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Document potential future strategies**
  - [x] 🟩 Create `ADR/testing/future-strategies.md` covering:
    - Property-based testing (fast-check)
    - Chaos testing
    - Visual regression testing
    - Formal verification (TLA+/Alloy)
    - Stress testing
    - Contract testing
  - [x] 🟩 Update README.md index
  - [x] 🟩 Update PLAN.md

### Phase 2: CRDT Inspector Utility

- [x] 🟩 **Step 4: Analyze and design CRDT inspection**
  - [x] 🟩 Analyze existing CRDT inspection code in ios-deletion-discovery branch
  - [x] 🟩 Design CRDTInspector API
  - [x] 🟩 Create `ADR/testing/crdt-inspection.md` documenting technique AND planned utility API
  - [x] 🟩 Update README.md index
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: Implement CRDTInspector utility (TDD)**
  - [x] 🟩 Write tests for CRDTInspector (`packages/desktop/e2e/utils/__tests__/crdt-inspector.test.ts`)
  - [x] 🟩 Implement `packages/desktop/e2e/utils/crdt-inspector.ts`
  - [x] 🟩 Verify tests pass (16 tests passing)
  - [x] 🟩 Update PLAN.md
  - [x] 🟩 **Deviation**: Updated `jest.config.js` to include `e2e/utils` in roots so e2e utility tests run with unit tests

### Phase 3: Feature Command Enhancement

- [x] 🟩 **Step 6: Update /feature command with verification dialogue**
  - [x] 🟩 Add "Verification Plan" section to Phase 1 (Analysis & Questions) in `.claude/commands/feature.md`
  - [x] 🟩 Include questions about feature characteristics to suggest appropriate strategies
  - [x] 🟩 Reference `ADR/testing/` catalog for strategy details
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Create VERIFICATION.md template**
  - [x] 🟩 Design template structure emphasizing automation over manual testing
  - [x] 🟩 Add template guidance to Phase 2 (Plan Creation) in feature.md
  - [x] 🟩 Create example VERIFICATION.md for this feature
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Update CLAUDE.md**
  - [x] 🟩 Add reference to `ADR/testing/` in the ADR Context Check section
  - [x] 🟩 Update PLAN.md

### Phase 4: Finalization

- [x] 🟩 **Step 9: Final review and CI**
  - [x] 🟩 Run full CI (format, lint, typecheck, test)
  - [x] 🟩 Fix formatting issues (12 files)
  - [x] 🟩 Fix sync-simulator.test.ts failures (6 tests - sharded directory structure + record length)
  - [x] 🟩 All tests pass (3131 tests)
  - [x] 🟩 Update PLAN.md to 100%

---

## Deferred Items

(Items moved here only with user approval)

- **Implementation of new testing strategies** (property-based testing, chaos testing, etc.) - Deferred per Q3 decision. Cataloged only; implementation in separate feature branches.

---

## Design Compliance

### Documents Checked

- `ADR/README.md` - Index format and structure
- `ADR/storage/format-design.md` - ADR frontmatter format

### Compliance Findings

| Requirement            | Status          | Notes                                       |
| ---------------------- | --------------- | ------------------------------------------- |
| ADR frontmatter format | ✅ Will comply  | Using `status`, `date`, `tags` format       |
| kebab-case filenames   | ✅ Will comply  | e.g., `sloppy-sync.md`, `multi-instance.md` |
| README.md index        | ✅ Will comply  | Following table format from ADR/README.md   |
| CLAUDE.md integration  | ⚠️ Added Step 8 | Need to add ADR/testing/ reference          |

### Plan Critique Findings

| Issue                                      | Resolution                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| crdt-inspection.md ordered before analysis | Moved to Step 4, after analysis                                                  |
| Missing CLAUDE.md update                   | Added Step 8                                                                     |
| No integration test for feature command    | Feature command is markdown interpreted by Claude Code - manual testing required |

---

## Verification Strategy

See [VERIFICATION.md](./VERIFICATION.md) (to be created in Step 7)

Primary verification approach:

- **Automated**: Unit tests for CRDTInspector utility
- **Review**: Documentation completeness check against existing test infrastructure
- **Manual**: Dry-run of updated `/feature` command on a test feature to verify dialogue works
