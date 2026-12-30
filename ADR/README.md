# Architecture Decision Records (ADR)

This directory contains Architecture Decision Records documenting key architectural decisions, design specifications, and technical patterns for NoteCove.

## Structure

ADRs are organized by category:

```
ADR/
├── storage/          # Storage format, CRDT, sync architecture, implementation tenets
├── architecture/     # High-level architectural decisions
├── integration/      # Integration patterns and protocols
├── security/         # Security posture, fuse hardening, threat model decisions
├── testing/          # Testing strategies and patterns
└── debugging/        # Debugging runbooks and tooling
```

## Index

### Storage

| Document                                                                       | Description                                                                                                                                                                 | Status | Tags                                                                         |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------- |
| [Storage_Implementation_Tenets.md](./storage/Storage_Implementation_Tenets.md) | Authoritative tenets for storage: file formats, CRDT scheme, activity logs, deletion, snapshots, write invariant                                                            | Active | storage, crdt, tenets, activity-log, deletion, sync                          |
| [format-design.md](./storage/format-design.md)                                 | Authoritative specification for CRDT-based storage format, including binary file formats, sync behavior, and database schema                                                | Active | storage, crdt, yjs, file-format, sync                                        |
| [supplemental.md](./storage/supplemental.md)                                   | Platform-specific implementation details, debugging tips, and cross-platform sync patterns                                                                                  | Active | storage, platform, debug, desktop, ios                                       |
| [sync-coordination.md](./storage/sync-coordination.md)                         | Technical specifications for cross-instance synchronization including activity logs, deletion logs, and polling mechanisms                                                  | Active | sync, coordination, activity-log, deletion-log, polling                      |
| [yjs-sync-architecture.md](./storage/yjs-sync-architecture.md)                 | Comprehensive documentation for Yjs sync architecture including desktop and iOS sync flows                                                                                  | Active | yjs, sync, crdt, desktop, ios                                                |
| [startup-sync-strategy.md](./storage/startup-sync-strategy.md)                 | Startup sync behavior: cold vs warm start, incremental sync, staleness detection, and reconciliation                                                                        | Active | sync, startup, performance, activity-log, incremental-sync                   |
| [activity-log-consumption.md](./storage/activity-log-consumption.md)           | Correct patterns for consuming activity log entries, sequence verification, and avoiding stale reads                                                                        | Active | sync, activity-log, consumption, polling, vector-clock                       |
| [incremental-sync-pattern.md](./storage/incremental-sync-pattern.md)           | Incremental sync using CRDT state vectors to avoid full document reloads                                                                                                    | Active | sync, crdt, performance, incremental, state-vector                           |
| [object-creation-lifecycle.md](./storage/object-creation-lifecycle.md)         | Required write sequence for all mutations: CRDT → activity log → SQL. Per-entity details and audit results                                                                  | Active | storage, crdt, creation, mutation, invariant, activity-log                   |
| [task-crdt-structure.md](./storage/task-crdt-structure.md)                     | Y.Doc structure for tasks: metadata map fields, task-specific fields, subtask linking                                                                                       | Active | storage, crdt, tasks, yjs, metadata                                          |
| [peer-received-updates.md](./storage/peer-received-updates.md)                 | Peer-received updates pattern: MPC holding area in `peer_pending_updates` DB, schema, cleanup mechanism, write invariant exception                                          | Active | storage, crdt, sync, mpc, peer, holding-area, write-invariant, sqlite        |
| [local-notification-rules.md](./storage/local-notification-rules.md)           | Local-only SQLite `notification_rules` table (CRDT exception): rule schema, origin classification reusing cli/sync signals, dedup/coalescing, orphan re-validation (gh#124) | Active | storage, notifications, local-only, crdt-exception, sqlite, tasks, cli, sync |

### Architecture

| Document                                                                          | Description                                                                                                                                                                                                                                                                          | Status | Tags                                                                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------- |
| [data-flow.md](./architecture/data-flow.md)                                       | Data flow architecture: UI reads from DB, CRDT is write authority, DB is write-through cache                                                                                                                                                                                         | Active | architecture, data-flow, crdt, database, ui, cache                                      |
| [cross-sd-move-state-machine.md](./architecture/cross-sd-move-state-machine.md)   | Architecture for robust cross-Storage Directory note moves with crash recovery and multi-instance coordination                                                                                                                                                                       | Active | architecture, state-machine, cross-sd, sync, recovery                                   |
| [cross-sd-migration-protocol.md](./architecture/cross-sd-migration-protocol.md)   | Formally-verified protocol for migrating CRDT files when a note/task moves to a different Storage Directory                                                                                                                                                                          | Active | architecture, crdt, cross-sd, migration, formal-verification                            |
| [ios-desktop-schema-alignment.md](./architecture/ios-desktop-schema-alignment.md) | iOS/Desktop SQLite schema alignment strategy, naming conventions, migration approach, and rollback strategy                                                                                                                                                                          | Active | architecture, schema, ios, desktop, database, migration                                 |
| [emoji-system.md](./architecture/emoji-system.md)                                 | Emoji shortcode system: registry format, storage as shortcodes, rendering at display time, autocomplete on desktop and iOS                                                                                                                                                           | Active | emoji, shortcodes, autocomplete, rendering, desktop, ios                                |
| [rich-text-comments.md](./architecture/rich-text-comments.md)                     | Rich-text comments: optional `contentJson` on threads/replies, helper functions, link safety, images as parent attachments, CLI `--format`/`--fields`, desktop and iOS composers                                                                                                     | Active | comments, rich-text, prosemirror, cli, ios, desktop                                     |
| [agent-legibility.md](./architecture/agent-legibility.md)                         | Website machine-readability for LLMs/AI agents: llms.txt format, JSON-LD, semantic HTML, sitemap, maintenance expectations                                                                                                                                                           | Active | website, agent, llms, llms.txt, json-ld, semantic-html, seo                             |
| [headless-disconnected-mode.md](./architecture/headless-disconnected-mode.md)     | `notecove link`/`notecove sync-agent` standalone SD replication: pluggable Transport (ssh-frame, local-fs), multi-SD `--config`, per-destination failure isolation, fs-watch-triggered push, opt-in periodic verify + diagnostic bundle export (gh#111)                              | Active | architecture, link, sync, ssh, local-fs, remote, transport, verify, diagnostics         |
| [apple-intents-siri-spotlight.md](./architecture/apple-intents-siri-spotlight.md) | Spotlight/`IndexedEntity` integration on iOS and the macOS companion app (NoteCoveMacShortcuts): shared `NoteCoveIntents` indexing implementation, trash/encrypted-SD-lock exclusion rules, new CLI API SD-status exposure, `@MainActor` audit; App Schema/Siri AI deferred (gh#128) | Active | ios, macos, spotlight, app-intents, siri, indexedentity, encryption, privacy, mainactor |
| [back-forward-navigation.md](./architecture/back-forward-navigation.md)           | Required checklist: every non-singleton item type's middle-pane detail view must wire up the shared `useNavigationHistory` back/forward stack (`nav-back-button`/`nav-forward-button`)                                                                  | Active | architecture, navigation, ui, convention, non-singleton                         |

### Integration

| Document                                                                       | Description                                                                                                                                                      | Status | Tags                                                                |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------- |
| [ipc-protocol.md](./integration/ipc-protocol.md)                               | Inter-process communication protocol between Electron main and renderer processes                                                                                | Active | ipc, electron, protocol, communication                              |
| [cli-ipc-architecture.md](./integration/cli-ipc-architecture.md)               | CLI↔Desktop communication via HTTP-over-Unix-socket: instance registry, discovery, auth                                                                          | Active | cli, ipc, unix-socket, instance-registry                            |
| [temporal-insight-engine.md](./integration/temporal-insight-engine.md)         | Temporal Insight Engine Phase 1+2: hot/cold SQL analytics via `modified` timestamp, CLI commands, daily-skill integration                                        | Active | cli, temporal, analytics, sql, llm, daily-skill                     |
| [event-system.md](./integration/event-system.md)                               | Event system: EventBus, SSE streaming endpoint, ring-buffer replay, CLI/MCP access patterns                                                                      | Active | events, sse, event-bus, ring-buffer, mcp, cli                       |
| [event-naming-convention.md](./integration/event-naming-convention.md)         | Naming convention: colon-syntax for broadcastToAll (renderer IPC), dot-syntax for emitLocalEvent (EventBus/SSE)                                                  | Active | ipc, events, naming, convention, broadcastToAll, renderer           |
| [activity-log.md](./integration/activity-log.md)                               | Per-device persistent event log: EventLogSink, EventLogRepository, retention, UI modal, CLI surface; naming disambiguation vs sync-layer activity log            | Active | activity-log, event-log, event-bus, sqlite, desktop, cli, retention |
| [cli-json-output-conventions.md](./integration/cli-json-output-conventions.md) | CLI `--json` output rules: `--json-format` docs must change with the response shape; expensive/internal fields are opt-in via `--fields`, never default or faked | Active | cli, json, json-format, fields, api-client, cli-server              |

### Testing

| Document                                                                 | Description                                                                                                          | Status | Tags                                                     |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------- |
| [README.md](./testing/README.md)                                         | Testing strategy catalog: overview of all available testing strategies and when to use each                          | Active | testing, strategy, overview                              |
| [unit-tests.md](./testing/unit-tests.md)                                 | Jest unit testing patterns and best practices                                                                        | Active | testing, unit, jest                                      |
| [e2e-playwright.md](./testing/e2e-playwright.md)                         | Playwright E2E testing patterns for Electron desktop app                                                             | Active | testing, e2e, playwright, electron                       |
| [multi-instance.md](./testing/multi-instance.md)                         | Two-instance shared-SD testing for cross-instance sync behavior                                                      | Active | testing, sync, multi-instance                            |
| [sloppy-sync.md](./testing/sloppy-sync.md)                               | FileSyncSimulator testing for unreliable cloud sync conditions                                                       | Active | testing, sync, sloppy, cloud                             |
| [crdt-inspection.md](./testing/crdt-inspection.md)                       | Direct CRDT file inspection and validation patterns                                                                  | Active | testing, crdt, inspection, validation                    |
| [sync-test-guardrails.md](./testing/sync-test-guardrails.md)             | 10-step checklist for adding new syncable entity types with required test coverage                                   | Active | testing, sync, guardrails, entity-type, ci               |
| [cli-endpoint-sync-coverage.md](./testing/cli-endpoint-sync-coverage.md) | Registry-based enforcement that every mutating CLI endpoint has a cross-machine sync test                            | Active | testing, cli, sync, cross-machine, enforcement, registry |
| [e2e-wait-primitives.md](./testing/e2e-wait-primitives.md)               | Condition-based wait helpers for reliable E2E test timing                                                            | Active | testing, e2e, wait, timing                               |
| [ios-testing.md](./testing/ios-testing.md)                               | iOS XCTest patterns and strategies                                                                                   | Active | testing, ios, xctest                                     |
| [property-testing.md](./testing/property-testing.md)                     | Property-based testing strategies for CRDT convergence                                                               | Active | testing, property, crdt                                  |
| [future-strategies.md](./testing/future-strategies.md)                   | Planned but not yet implemented testing strategies                                                                   | Draft  | testing, future, planned                                 |
| [critical-test-protection.md](./testing/critical-test-protection.md)     | Three-layer CI enforcement: catalog, skip detection, coverage thresholds for CRDT/replication tests                  | Active | testing, ci, enforcement, crdt, sync, critical, catalog  |
| [accessibility.md](./testing/accessibility.md)                           | WCAG 2.2 AA testing layers (desktop, website, iOS), manual screen reader checks, rules for new UI, known limitations | Active | testing, accessibility, a11y, wcag, axe, voiceover, ios  |

### Security

| Document                                                          | Description                                                                                                                                                                                                                                                                                   | Status     | Tags                                                                                   |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------- |
| [electron-hardening.md](./security/electron-hardening.md)         | Electron fuse configuration: rationale per fuse, RunAsNode/CLI dependency, unpacked-natives gap, CVE status, source protection decision                                                                                                                                                       | Active     | security, electron, fuses, hardening, cli                                              |
| [entitlements.md](./security/entitlements.md)                     | Ed25519 JWT license system (REMOVED on desktop in v1.0.3, and on iOS as part of the post-quantum migration — historical reference only; no entitlement/licensing system exists on any platform)                                                                                               | Superseded | security, entitlements, licensing, jwt, ed25519, desktop, ios, bibtex                  |
| [encryption-at-rest.md](./security/encryption-at-rest.md)         | Encryption at rest: threat model, NCE1 frame format (random nonces, per-file HKDF keys), logical offsets, key slots, locking, SD_VERSION 2, SD conversion, iOS implementation (gateway, key registry, Keychain, locking) (historical nonce audit appended)                                    | Active     | security, encryption, nce1, aes-gcm, hkdf, argon2id, key-slots, storage, crdt          |
| [post-quantum-migration.md](./security/post-quantum-migration.md) | Post-quantum migration index: iOS entitlements removed (not migrated), Node bumped to >=24.6.0 for native ML-DSA, hybrid Ed25519+ML-DSA release-manifest signing (soft rollout, fail closed), SSH transport PQ-KEX client warning/docs, encryption-at-rest audited and confirmed out of scope | Active     | security, post-quantum, ml-dsa, ed25519, entitlements, release-signing, ssh, migration |

### Debugging

| Document                           | Description                                                                     | Status | Tags                            |
| ---------------------------------- | ------------------------------------------------------------------------------- | ------ | ------------------------------- |
| [README.md](./debugging/README.md) | Debugging runbook: maps symptoms to diagnostic tools and step-by-step workflows | Active | debugging, runbook, crdt, tools |

## When to Read ADRs

### For AI Agents (Claude)

Use this table to find relevant ADRs for any work. When in doubt, use an Explore subagent to search the ADR directory.

| You are working on...                                                                                                                                   | Read these ADRs                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Storage, CRDT, or sync logic                                                                                                                            | `storage/Storage_Implementation_Tenets.md`, `storage/format-design.md`, `storage/yjs-sync-architecture.md`       |
| Adding or modifying a write path (create/update/delete)                                                                                                 | `storage/Storage_Implementation_Tenets.md` (write invariant), `storage/object-creation-lifecycle.md`             |
| Adding a new syncable entity type                                                                                                                       | `testing/sync-test-guardrails.md` (mandatory 10-step checklist)                                                  |
| Data flow / UI-reads-from-DB pattern                                                                                                                    | `architecture/data-flow.md`                                                                                      |
| Active SD concept or sync-layer SD selection                                                                                                            | `architecture/data-flow.md` ("Active SD Is a UI Concern" section)                                                |
| Cross-SD move or copy operations                                                                                                                        | `architecture/cross-sd-move-state-machine.md`                                                                    |
| Moving CRDT files between Storage Directories                                                                                                           | `architecture/cross-sd-migration-protocol.md`                                                                    |
| IPC / Electron main↔renderer communication                                                                                                              | `integration/ipc-protocol.md`                                                                                    |
| CLI↔Desktop communication or instance discovery                                                                                                         | `integration/cli-ipc-architecture.md`                                                                            |
| Event system, SSE stream, or EventBus                                                                                                                   | `integration/event-system.md`                                                                                    |
| Adding a `broadcastToAll` or `emitLocalEvent` call                                                                                                      | `integration/event-naming-convention.md`                                                                         |
| Adding or changing a CLI `--json` output shape or a `--fields`-style flag                                                                               | `integration/cli-json-output-conventions.md`                                                                     |
| Database schema or iOS/Desktop migrations                                                                                                               | `architecture/ios-desktop-schema-alignment.md`                                                                   |
| Emoji shortcodes or autocomplete                                                                                                                        | `architecture/emoji-system.md`                                                                                   |
| Comment content, comment composer or renderer, comment images, comment CLI/MCP output                                                                   | `architecture/rich-text-comments.md`                                                                             |
| Task CRDT structure or task metadata fields                                                                                                             | `storage/task-crdt-structure.md`                                                                                 |
| Sync startup behavior or staleness detection                                                                                                            | `storage/startup-sync-strategy.md`, `storage/activity-log-consumption.md`                                        |
| Incremental sync or state vectors                                                                                                                       | `storage/incremental-sync-pattern.md`                                                                            |
| MPC/peer transport, peer-to-peer sync, or `peer_pending_updates` table                                                                                  | `storage/peer-received-updates.md`                                                                               |
| Notification rules, `notification_rules` table, or any new local-only (non-synced) SQLite table                                                         | `storage/local-notification-rules.md`                                                                            |
| Debugging data corruption or CRDT issues                                                                                                                | `debugging/README.md`                                                                                            |
| Testing strategy for a new feature                                                                                                                      | `testing/README.md` (strategy catalog)                                                                           |
| Adding a new mutating CLI endpoint                                                                                                                      | `testing/cli-endpoint-sync-coverage.md` (registry, startup check, cross-machine test)                            |
| Adding, renaming, or removing a core CRDT/replication test                                                                                              | `testing/critical-test-protection.md` (update catalog; understand skip detection scope)                          |
| Adding or changing renderer UI, popups, drag-and-drop, theme colours, website styles, or iOS views/Share/widgets/editor web bundle                      | `testing/accessibility.md` (WCAG 2.2 AA rules, a11y tests, VoiceOver script)                                     |
| Temporal analytics / hot-cold CLI queries                                                                                                               | `integration/temporal-insight-engine.md`                                                                         |
| Activity Log feature (EventLogSink, EventLogRepository, ActivityLogModal, `notecove activity` CLI)                                                      | `integration/activity-log.md` — **read before touching any EventLog\* class or `event_log` table**               |
| Website, SEO, agent-legibility, or llms.txt/JSON-LD/semantic HTML changes                                                                               | `architecture/agent-legibility.md`                                                                               |
| `notecove link`/`notecove sync-agent`, SSH or local-fs SD replication, multi-SD `--config`, fs-watch push, `--verify-interval`/diagnostic bundle export | `architecture/headless-disconnected-mode.md`, `debugging/README.md` (operational runbook)                        |
| Spotlight/`IndexedEntity` integration, the macOS companion app (NoteCoveMacShortcuts), or App Intents/Siri                                              | `architecture/apple-intents-siri-spotlight.md`, `security/encryption-at-rest.md` (locked/encrypted SD exclusion) |
| Adding a middle-pane detail/content view for a new non-singleton item type (notes/tasks/chat-channels-style)                                            | `architecture/back-forward-navigation.md` — **mandatory checklist**: wire up `useNavigationHistory` back/forward before shipping |
| UI-only changes                                                                                                                                         | None required (unless they affect IPC calls)                                                                     |
| Simple isolated bug fixes                                                                                                                               | None required                                                                                                    |
| Electron security configuration or fuse hardening                                                                                                       | `security/electron-hardening.md`                                                                                 |
| License/entitlement system or feature gating (REMOVED on desktop in v1.0.3 and on iOS during the post-quantum migration — no platform has one)          | `security/entitlements.md` (superseded, historical reference only)                                               |
| Encryption at rest, NCE1 format, key slots/unlock, SD conversion, or any file write path in an encrypted SD                                             | `security/encryption-at-rest.md`                                                                                 |
| Post-quantum cryptography, ML-DSA, release-manifest signing, or SSH transport key-exchange version guidance                                             | `security/post-quantum-migration.md`                                                                             |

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
4. **Update this README.md index** — add a row to the appropriate table and a row to the "When to Read ADRs" routing table if it introduces new guidance
5. If the ADR adds new Claude guidance, check whether `CLAUDE.md` needs updating too

## History

- 2026-12-30: Added `architecture/back-forward-navigation.md` (every non-singleton item type's middle-pane detail view must wire up the shared `useNavigationHistory` back/forward stack — checklist prompted by chat channels initially shipping without it). `storage/Storage_Implementation_Tenets.md` gained an explicit item-type naming convention note (kebab-case, e.g. `chat-channel`/`virtual-folder`/`media-note`) after `chatChannel` was found to be the one camelCase outlier among item-type literals; fixed across `activity-logger.ts`, `activity-sync.ts`, `deletion-logger.ts`, `entity-registry.ts`, `schema.ts`'s `pending_item_sync` CHECK constraint, and all call sites — no new migration, since the CHECK constraint literal was only ever live in this still-unshipped chat-channels feature branch (gh#131).
- 2026-12-25: Added `security/post-quantum-migration.md` (index for the full post-quantum migration: iOS entitlements removed rather than migrated, Node bumped to >=24.6.0 for native ML-DSA, hybrid Ed25519+ML-DSA release-manifest signing with soft rollout/fail-closed semantics, SSH transport PQ-KEX client-side version warning, encryption-at-rest audited and confirmed already quantum-resistant). `security/entitlements.md`'s index row and this table's entitlement-routing row updated to reflect iOS removal (desktop was already superseded in 2026-04-28).
- 2026-12-24: Added `architecture/apple-intents-siri-spotlight.md` (gh#128 — Spotlight/`IndexedEntity` on iOS and the macOS companion app, shared `NoteCoveIntents` indexing implementation, trash/encrypted-SD-lock exclusion with a global opt-in forced off in paranoid mode, new CLI API SD-status exposure for the companion app, `@MainActor` audit of `IntentService.swift`/`DatabaseManager`; App Schema/Siri AI deferred pending Developer Preview GA)
- 2026-12-20: Added `storage/local-notification-rules.md` (gh#124 — local-only SQLite `notification_rules` table as a second CRDT-exception precedent alongside App-Local Profile Configuration; origin classification reusing existing cli/sync signals rather than a new CRDT origin tag)
- 2026-12-04: `architecture/headless-disconnected-mode.md` gained the gh#111 addendum: empty-leaf-directory replication (`sync-batch.dirs`), the `verify-request`/`verify-response` manifest exchange, the opt-in `--verify-interval` timer with transient-vs-confirmed quiescence classification (`VerifyMonitor`), and `--verify-bundle-dir` diagnostic bundle export on a confirmed mismatch (`diagnostic-request`/`diagnostic-response`). `debugging/README.md` gained a matching runbook section.
- 2026-10-23: Rewrote `architecture/headless-disconnected-mode.md` — dropped the headless-Electron-daemon dependency (now GH issue #33, separate ticket); `notecove link`/`notecove sync-agent` are standalone (direct SD file read/write, no app process on either side); added the pluggable Transport abstraction (`ssh-frame`, `local-fs`) with a failure-signaling contract, multi-SD `--config` with per-SD/per-destination failure isolation and crash containment, and media/attachment replication in scope from the start. Event streaming and `notecove open` forwarding deferred; `--fresh` now backed by a `sync-request`/`sync-response` message type instead of an SSE subscription.
- 2026-10-17: `security/encryption-at-rest.md` gained an iOS section (SDFileGateway, key registry path normalisation, Keychain key storage, locking, plaintext hand-off) and the SD_VERSION 2 paragraph no longer says iOS refuses; `testing/ios-testing.md` gained a manual encrypted-SD device checklist
- 2026-10-17: `testing/e2e-playwright.md` gained a headless / no-focus-steal section (`isHeadlessTestRun()`, focus-guard scan test, direct-launch rule, regression probe)
- 2026-10-15: `testing/accessibility.md` gained an iOS section (audit matrix, AccessibleColors, rules, manual checklist, limitations)
- 2026-10-12: Added `testing/accessibility.md` (WCAG 2.2 AA: axe/keyboard/screen-reader/zoom e2e, VoiceOver script, rules for new UI, known limitations)
- 2026-09-26: Added `integration/cli-json-output-conventions.md` (`--json-format` docs must change with the response shape; expensive/internal fields opt-in via `--fields`, never default or faked)
- 2026-05-19: Added `architecture/headless-disconnected-mode.md` (headless Electron daemon for Linux VM, SSH sync link protocol, event streaming for near-real-time Mac→VM sync, `notecove open` forwarding, setup UX)
- 2026-05-14: Added `architecture/agent-legibility.md` (website machine-readability for LLMs/AI agents: llms.txt, JSON-LD, semantic HTML, sitemap)
- 2026-05-01: Added `storage/peer-received-updates.md` (peer-received updates pattern: MPC holding area in `peer_pending_updates` DB, schema, cleanup mechanism, write invariant exception)
- 2026-04-28: Superseded `security/entitlements.md` for desktop — license-key/entitlement system removed in v1.0.3, BibTeX now available to all desktop users; iOS retains its own EntitlementService
- 2026-10-03: Rewrote `security/encryption-at-rest.md` (NCE1 format with random nonces and per-file keys, logical offsets, key slots, locking, SD_VERSION 2, SD conversion; the old nonce audit is kept as historical context). `storage/Storage_Implementation_Tenets.md` item 7 now lists the three permitted whole-file deletions (snapshot cleanup, hard delete, key-slot removal)
- 2026-04-21: Added `security/encryption-at-rest.md` (nonce safety audit: file-by-file write-pattern analysis, invariant, per-file constraints/mitigations)
- 2026-04-21: Added `testing/critical-test-protection.md` (three-layer CI enforcement: critical test catalog, skip detection, per-file coverage thresholds for CRDT/replication tests)
- 2026-04-17: Added `integration/activity-log.md` (Activity Log feature: EventLogSink, EventLogRepository, retention, UI modal, CLI surface; naming disambiguation)
- 2026-04-15: Added `security/entitlements.md` (Ed25519 JWT license system, platform gating patterns, key management)
- 2026-10-02: `integration/event-naming-convention.md` — migrated all `note.*` renderer channels to colon syntax
- 2026-04-14: Added `integration/event-naming-convention.md` (colon-syntax vs dot-syntax naming rules for broadcastToAll vs emitLocalEvent)
- 2026-04-10: Added `integration/temporal-insight-engine.md` (TIE Phase 1+2 — hot/cold SQL analytics)
- 2026-04-08: Added `security/electron-hardening.md`; created `security/` category
- 2026-04-04: Moved `Storage_Implementation_Tenets.md` and `task-crdt-structure.md` into `storage/`; added missing documents to index; expanded AI routing table
- 2026-01-28: Initial ADR structure created, migrated technical documents from website
- ADRs contain decisions and specifications from 2025-01 through 2025-11
