# Testing Strategies

This directory documents verification and testing strategies for NoteCove development. Each strategy includes guidance on when to use it, implementation patterns, and pointers to existing code.

## Purpose

The goal is to minimize manual user verification by:

1. Cataloging automated testing approaches
2. Providing guidance on which strategies apply to which feature types
3. Documenting how to implement each strategy

## Index

### Active Strategies

| Document                                                     | Description                                                                                    | When to Use                               |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------- |
| [unit-tests.md](./unit-tests.md)                             | Jest unit tests with mocks                                                                     | All code changes (TDD baseline)           |
| [e2e-playwright.md](./e2e-playwright.md)                     | Playwright E2E testing for Electron                                                            | Desktop feature verification              |
| [multi-instance.md](./multi-instance.md)                     | Two Electron instances with shared storage                                                     | Sync behavior, conflict resolution        |
| [sloppy-sync.md](./sloppy-sync.md)                           | FileSyncSimulator for unreliable cloud sync                                                    | Cross-machine sync robustness             |
| [crdt-inspection.md](./crdt-inspection.md)                   | Direct CRDT file inspection and validation                                                     | Storage format, CRDT integrity            |
| [ios-testing.md](./ios-testing.md)                           | iOS XCTest unit and UI tests                                                                   | iOS-specific features                     |
| [sync-test-guardrails.md](./sync-test-guardrails.md)         | Entity type sync test coverage enforcement                                                     | Adding new entity types or fields         |
| [property-testing.md](./property-testing.md)                 | fast-check property-based testing                                                              | CRDT correctness, format invariants       |
| [e2e-wait-primitives.md](./e2e-wait-primitives.md)           | Condition-based wait helpers for E2E tests                                                     | All E2E test development                  |
| [critical-test-protection.md](./critical-test-protection.md) | Three-layer CI enforcement against test decay for CRDT/replication tests                       | Always — protects catalog, skip, coverage |
| [accessibility.md](./accessibility.md)                       | WCAG 2.2 AA: axe/keyboard/screen-reader/zoom e2e, VoiceOver script, iOS audit matrix, UI rules | UI changes, theme colours, website        |

### Future Strategies

| Document                                       | Description                              | Status       |
| ---------------------------------------------- | ---------------------------------------- | ------------ |
| [future-strategies.md](./future-strategies.md) | Potential strategies not yet implemented | Catalog only |

## Strategy Selection Guide

When planning verification for a feature, consider:

| Feature Type                         | Primary Strategies                        | Secondary Strategies              |
| ------------------------------------ | ----------------------------------------- | --------------------------------- |
| **UI-only changes**                  | e2e-playwright                            | -                                 |
| **Business logic**                   | unit-tests                                | -                                 |
| **Sync/CRDT operations**             | unit-tests, multi-instance, sloppy-sync   | crdt-inspection, property-testing |
| **Cross-machine sync**               | multi-instance, sloppy-sync               | crdt-inspection, property-testing |
| **Storage format changes**           | unit-tests, crdt-inspection               | multi-instance, property-testing  |
| **iOS features**                     | ios-testing                               | -                                 |
| **Cross-platform features**          | unit-tests, e2e-playwright, ios-testing   | multi-instance                    |
| **New entity types/fields**          | sync-test-guardrails                      | multi-instance                    |
| **Adding/renaming a core CRDT test** | critical-test-protection (update catalog) | -                                 |

## Adding New Strategies

When adding a new testing strategy:

1. Create a new file using kebab-case naming (e.g., `property-testing.md`)
2. Include frontmatter with status, date, and tags
3. Document:
   - When to use the strategy
   - How to implement it
   - Example code or file references
   - Limitations and trade-offs
4. Update this README.md index
5. If the strategy is implemented, move it from "Future Strategies" to "Active Strategies"
