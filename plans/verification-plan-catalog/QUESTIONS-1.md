# Questions & Analysis - Verification Plan Catalog

## Relevant Design Documents

This feature is about Claude Code's internal workflow and testing infrastructure, not about NoteCove's core architecture. However, understanding the existing test infrastructure relies on:

- **E2E test utilities**: `packages/desktop/e2e/utils/sync-simulator.ts`, `packages/desktop/e2e/utils/sd-helpers.ts`
- **Cross-machine sync helpers**: `packages/desktop/e2e/cross-machine-sync-helpers.ts`
- **iOS Testing Guide**: `packages/ios/TESTING.md`
- **ADR structure (for reference)**: `ADR/README.md` - as a model for how to organize a testing strategy catalog

## Feature Understanding

### What We're Building

1. **Testing Strategy Catalog** - A structured reference document (similar to ADRs) that catalogs verification approaches
2. **Feature Command Enhancement** - Add a "verification plan" section to the `/feature` command that suggests appropriate strategies based on feature type

### Existing Testing Strategies Discovered

| Strategy                            | Description                                              | Location                                                                 | When to Use                               |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------- |
| **Unit Tests (Jest)**               | Fast, isolated tests with mocks                          | `packages/*/src/**/__tests__/*.test.ts`                                  | All code changes (TDD)                    |
| **E2E Tests (Playwright)**          | Full Electron app testing                                | `packages/desktop/e2e/*.spec.ts`                                         | Desktop feature verification              |
| **Multi-Instance Testing**          | Two Electron instances with shared storage               | `e2e/cross-instance-bugs.spec.ts`, `e2e/multi-sd-cross-instance.spec.ts` | Sync behavior, conflict resolution        |
| **FileSyncSimulator (Sloppy Sync)** | Simulates unreliable cloud sync (partial writes, delays) | `e2e/utils/sync-simulator.ts`                                            | Cross-machine sync robustness             |
| **Programmatic SD Manipulation**    | Direct CRDT/storage file inspection and manipulation     | `ios-deletion-discovery` branch tests                                    | CRDT integrity, storage format validation |
| **iOS UI Tests (XCTest)**           | Swift UI test suite                                      | `packages/ios/NoteCoveUITests/`                                          | iOS-specific features                     |
| **iOS Unit Tests**                  | Swift unit tests with coverage gates                     | `packages/ios/NoteCoveTests/`                                            | iOS business logic                        |

### Potential New Strategies to Consider

| Strategy                      | Description                                            | Complexity | Value                            |
| ----------------------------- | ------------------------------------------------------ | ---------- | -------------------------------- |
| **Property-Based Testing**    | Generate random inputs to find edge cases (fast-check) | Medium     | High for CRDT operations         |
| **Snapshot Testing**          | Compare CRDT binary states across runs                 | Low        | Medium for regression detection  |
| **Chaos Testing**             | Random process kills, network partitions               | High       | High for sync robustness         |
| **Mutation Testing**          | Verify test quality by mutating code                   | Medium     | Medium for test coverage quality |
| **Visual Regression Testing** | Screenshot comparisons (Playwright has this)           | Low        | Medium for UI changes            |
| **Formal Verification**       | TLA+/Alloy for sync protocol specification             | Very High  | High for protocol correctness    |
| **Model Checking**            | State space exploration for race conditions            | High       | High for concurrent code         |
| **Contract Testing**          | IPC interface contracts between main/renderer          | Medium     | Medium for API stability         |
| **Stress Testing**            | High volume operations (many notes, large docs)        | Medium     | High for performance edge cases  |

## Questions

### 1. Location of Testing Strategy Catalog

Where should the testing strategy catalog live?

**Options:**

- A) `ADR/testing/` - Parallel to existing ADR structure
- B) `.claude/testing-strategies/` - Part of Claude configuration
- C) `docs/testing/` - Generic documentation
- D) `ADR/testing-strategies.md` - Single file in ADR root

**My recommendation**: Option A (`ADR/testing/`) to mirror existing ADR structure with its own README.md index. Each strategy could have its own file (like `unit-tests.md`, `sloppy-sync.md`, etc.).

Agree

### 2. How to Suggest Strategies in Feature Command

How should the verification plan section work in `/feature`?

**Options:**

- A) Manual selection - User chooses from a list
- B) Heuristic matching - Claude suggests based on feature keywords (sync → sloppy sync tests, UI → visual regression)
- C) Interactive dialogue - Claude asks clarifying questions about the feature nature
- D) Required checklist - All strategies evaluated as applicable/not applicable

**My recommendation**: Option C - Interactive dialogue in Phase 1 where Claude asks about feature characteristics and then suggests relevant strategies.

agree with C - fits into the existing Q&A structure

### 3. Scope of New Strategies

Should we implement new testing strategies as part of this feature, or just catalog the potential for them?

**Options:**

- A) Catalog only - Document what exists and what could exist
- B) Implement one or two high-value additions (e.g., property-based testing)
- C) Full implementation of all suggested strategies

**My recommendation**: Option A for now - catalog existing + potential strategies. Defer implementation to separate feature branches.

A

### 4. Website Documentation

This is an internal developer/Claude workflow enhancement. It doesn't warrant website feature documentation.

**Confirm?** This is purely internal tooling, not a user-facing feature.

agree

### 5. ios-deletion-discovery Branch

The `ios-deletion-discovery` branch has tests that directly inspect CRDT files on disk (e.g., reading `.crdtlog` files, verifying Y.Map formats). This is currently feature-branch specific.

**Question**: Should we formalize this as a reusable testing utility (e.g., `CRDTInspector` class) as part of this work, or just document it as a technique?

yes, formalize this

### 6. Integration with Plan Maintenance

The feature command already has plan maintenance built in. Should the verification plan be:

- A) A separate section in PLAN.md ("Verification Strategy")
- B) Tests integrated into existing task items (current TDD approach)
- C) A separate VERIFICATION.md file in the plan directory
- D) Both B and C - TDD for implementation, VERIFICATION.md for manual/exploratory testing

**My recommendation**: Option D - Keep TDD for unit/integration tests, add VERIFICATION.md for the broader verification strategy including manual testing and strategies that go beyond automated tests.

Agree - but the goal should be that you should look for ways to make it so that the user doesn't have to do the manual things -- i.e. automate the manual tests.

---

## Summary of Key Decisions Needed

1. Where to put the catalog (`ADR/testing/` recommended)
2. How to suggest strategies in `/feature` (interactive dialogue recommended)
3. Scope of new strategy implementation (catalog only recommended)
4. Confirm no website docs needed
5. Formalize CRDT inspection as utility or just document technique
6. How verification integrates with plan files (VERIFICATION.md recommended)
