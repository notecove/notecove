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

### Storage

| Document                                                             | Description                                                                                                                  | Status | Tags                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------- |
| [format-design.md](./storage/format-design.md)                       | Authoritative specification for CRDT-based storage format, including binary file formats, sync behavior, and database schema | Active | storage, crdt, yjs, file-format, sync                      |
| [supplemental.md](./storage/supplemental.md)                         | Platform-specific implementation details, debugging tips, and cross-platform sync patterns                                   | Active | storage, platform, debug, desktop, ios                     |
| [sync-coordination.md](./storage/sync-coordination.md)               | Technical specifications for cross-instance synchronization including activity logs, deletion logs, and polling mechanisms   | Active | sync, coordination, activity-log, deletion-log, polling    |
| [yjs-sync-architecture.md](./storage/yjs-sync-architecture.md)       | Comprehensive documentation for Yjs sync architecture including desktop and iOS sync flows                                   | Active | yjs, sync, crdt, desktop, ios                              |
| [startup-sync-strategy.md](./storage/startup-sync-strategy.md)       | Startup sync behavior: cold vs warm start, incremental sync, staleness detection, and reconciliation                         | Active | sync, startup, performance, activity-log, incremental-sync |
| [activity-log-consumption.md](./storage/activity-log-consumption.md) | Correct patterns for consuming activity log entries, sequence verification, and avoiding stale reads                         | Active | sync, activity-log, consumption, polling, vector-clock     |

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

## When to Read ADRs

### For AI Agents (Claude)

See [CLAUDE.md](../CLAUDE.md) for instructions on when Claude should read ADRs during feature development and bug fixes.

Quick reference:

- **Storage/CRDT/Sync work** → Read `ADR/storage/`
- **Cross-SD operations** → Read `ADR/architecture/cross-sd-move-state-machine.md`
- **IPC/Electron work** → Read `ADR/integration/ipc-protocol.md`
- **Emoji shortcodes/autocomplete** → Read `ADR/architecture/emoji-system.md`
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
