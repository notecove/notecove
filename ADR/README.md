# Architecture Decision Records (ADR)

This directory contains Architecture Decision Records documenting key architectural decisions, design specifications, and technical patterns for NoteCove.

## Structure

ADRs are organized by category:

```
ADR/
├── storage/          # Storage format, CRDT, sync architecture
├── architecture/     # High-level architectural decisions
└── integration/      # Integration patterns and protocols
```

## Index

### Root-Level

| Document                                                               | Description                                                                                                      | Status | Tags                                                |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------- |
| [Storage_Implementation_Tenets.md](./Storage_Implementation_Tenets.md) | Authoritative tenets for storage: file formats, CRDT scheme, activity logs, deletion, snapshots, write invariant | Active | storage, crdt, tenets, activity-log, deletion, sync |

### Storage

| Document                                                               | Description                                                                                                                  | Status | Tags                                                       |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------- |
| [format-design.md](./storage/format-design.md)                         | Authoritative specification for CRDT-based storage format, including binary file formats, sync behavior, and database schema | Active | storage, crdt, yjs, file-format, sync                      |
| [supplemental.md](./storage/supplemental.md)                           | Platform-specific implementation details, debugging tips, and cross-platform sync patterns                                   | Active | storage, platform, debug, desktop, ios                     |
| [sync-coordination.md](./storage/sync-coordination.md)                 | Technical specifications for cross-instance synchronization including activity logs, deletion logs, and polling mechanisms   | Active | sync, coordination, activity-log, deletion-log, polling    |
| [yjs-sync-architecture.md](./storage/yjs-sync-architecture.md)         | Comprehensive documentation for Yjs sync architecture including desktop and iOS sync flows                                   | Active | yjs, sync, crdt, desktop, ios                              |
| [startup-sync-strategy.md](./storage/startup-sync-strategy.md)         | Startup sync behavior: cold vs warm start, incremental sync, staleness detection, and reconciliation                         | Active | sync, startup, performance, activity-log, incremental-sync |
| [activity-log-consumption.md](./storage/activity-log-consumption.md)   | Correct patterns for consuming activity log entries, sequence verification, and avoiding stale reads                         | Active | sync, activity-log, consumption, polling, vector-clock     |
| [incremental-sync-pattern.md](./storage/incremental-sync-pattern.md)   | Incremental sync using CRDT state vectors to avoid full document reloads                                                     | Active | sync, crdt, performance, incremental, state-vector         |
| [object-creation-lifecycle.md](./storage/object-creation-lifecycle.md) | Required write sequence for all mutations: CRDT → activity log → SQL. Per-entity details and audit results                   | Active | storage, crdt, creation, mutation, invariant, activity-log |

### Architecture

| Document                                                                          | Description                                                                                                                | Status | Tags                                                     |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------- |
| [data-flow.md](./architecture/data-flow.md)                                       | Data flow architecture: UI reads from DB, CRDT is write authority, DB is write-through cache                               | Active | architecture, data-flow, crdt, database, ui, cache       |
| [cross-sd-move-state-machine.md](./architecture/cross-sd-move-state-machine.md)   | Architecture for robust cross-Storage Directory note moves with crash recovery and multi-instance coordination             | Active | architecture, state-machine, cross-sd, sync, recovery    |
| [ios-desktop-schema-alignment.md](./architecture/ios-desktop-schema-alignment.md) | iOS/Desktop SQLite schema alignment strategy, naming conventions, migration approach, and rollback strategy                | Active | architecture, schema, ios, desktop, database, migration  |
| [emoji-system.md](./architecture/emoji-system.md)                                 | Emoji shortcode system: registry format, storage as shortcodes, rendering at display time, autocomplete on desktop and iOS | Active | emoji, shortcodes, autocomplete, rendering, desktop, ios |

### Integration

| Document                                         | Description                                                                       | Status | Tags                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------- | ------ | -------------------------------------- |
| [ipc-protocol.md](./integration/ipc-protocol.md) | Inter-process communication protocol between Electron main and renderer processes | Active | ipc, electron, protocol, communication |

### Testing

| Document                                                     | Description                                                                                 | Status | Tags                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------ | ------------------------------------------ |
| [README.md](./testing/README.md)                             | Testing strategy catalog: overview of all available testing strategies and when to use each | Active | testing, strategy, overview                |
| [unit-tests.md](./testing/unit-tests.md)                     | Jest unit testing patterns and best practices                                               | Active | testing, unit, jest                        |
| [e2e-playwright.md](./testing/e2e-playwright.md)             | Playwright E2E testing patterns for Electron desktop app                                    | Active | testing, e2e, playwright, electron         |
| [multi-instance.md](./testing/multi-instance.md)             | Two-instance shared-SD testing for cross-instance sync behavior                             | Active | testing, sync, multi-instance              |
| [sloppy-sync.md](./testing/sloppy-sync.md)                   | FileSyncSimulator testing for unreliable cloud sync conditions                              | Active | testing, sync, sloppy, cloud               |
| [crdt-inspection.md](./testing/crdt-inspection.md)           | Direct CRDT file inspection and validation patterns                                         | Active | testing, crdt, inspection, validation      |
| [sync-test-guardrails.md](./testing/sync-test-guardrails.md) | 10-step checklist for adding new syncable entity types with required test coverage          | Active | testing, sync, guardrails, entity-type, ci |
| [e2e-wait-primitives.md](./testing/e2e-wait-primitives.md)   | Condition-based wait helpers for reliable E2E test timing                                   | Active | testing, e2e, wait, timing                 |
| [ios-testing.md](./testing/ios-testing.md)                   | iOS XCTest patterns and strategies                                                          | Active | testing, ios, xctest                       |
| [property-testing.md](./testing/property-testing.md)         | Property-based testing strategies for CRDT convergence                                      | Active | testing, property, crdt                    |
| [future-strategies.md](./testing/future-strategies.md)       | Planned but not yet implemented testing strategies                                          | Draft  | testing, future, planned                   |

## When to Read ADRs

### For AI Agents (Claude)

See [CLAUDE.md](../CLAUDE.md) for instructions on when Claude should read ADRs during feature development and bug fixes.

Quick reference:

- **Storage/CRDT/Sync work** → Read `ADR/storage/` + `ADR/Storage_Implementation_Tenets.md`
- **Adding or modifying write paths** (create, update, delete) → Read `ADR/Storage_Implementation_Tenets.md` (write invariant section) + `ADR/storage/object-creation-lifecycle.md`
- **Adding new entity types** → Read `ADR/testing/sync-test-guardrails.md` (mandatory 10-step checklist)
- **Cross-SD operations** → Read `ADR/architecture/cross-sd-move-state-machine.md`
- **IPC/Electron work** → Read `ADR/integration/ipc-protocol.md`
- **Emoji shortcodes/autocomplete** → Read `ADR/architecture/emoji-system.md`
- **Testing strategies** → Read `ADR/testing/README.md`
- **If unsure** → Use Explore subagent to determine relevance

### For Human Developers

Read ADRs when:

- Working on the storage layer or sync system
- Modifying CRDT-related code
- Implementing cross-storage-directory features
- Changing IPC communication patterns
- Understanding architectural constraints for a feature

Skip ADRs when:

- Making UI-only changes (unless they affect IPC)
- Fixing isolated bugs in components
- Writing or updating tests only

## ADR Format

Each ADR includes frontmatter with metadata:

```markdown
---
status: active | superseded | deprecated
date: YYYY-MM-DD
tags: [tag1, tag2, tag3]
---
```

**Status values:**

- `active` - Current, authoritative guidance
- `superseded` - Replaced by a newer ADR
- `deprecated` - No longer recommended, kept for historical reference

## Adding New ADRs

When creating a new ADR:

1. Choose the appropriate category directory
2. Use kebab-case for filenames (e.g., `feature-name.md`)
3. Add frontmatter with status, date, and tags
4. Update this README.md index
5. If relevant to AI agents, update CLAUDE.md guidance

## History

- 2026-01-28: Initial ADR structure created, migrated technical documents from website
- ADRs contain decisions and specifications from 2025-01 through 2025-11
