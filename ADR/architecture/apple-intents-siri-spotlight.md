---
status: active
date: 2026-12-24
tags: [ios, macos, spotlight, app-intents, siri, indexedentity, encryption, privacy, mainactor]
---

# Apple Intents, Shortcuts, Siri and Spotlight Integration

Source: GitHub issue notecove/notecove#128 ("Make NoteCove work with Siri"). Covers Spotlight
search integration on iOS and the macOS companion app (`packages/macos/NoteCoveMacShortcuts`),
plus the `@MainActor` audit this work required on iOS. The App Schema / `.tool` / conversational
Siri-AI layer (Apple's App Intents extensions announced for iOS 27) is explicitly **deferred** —
see "Deferred: App Schema / Siri AI" below.

---

## Scope Decision

Apple's Siri AI `.tool`/`AppSchema` layer is a Developer Preview as of this writing: TestFlight-
internal-only distribution, unreliable Simulator support, and a reported EU developer
restriction. NoteCove ships the parts of this integration that work today on shipping iOS/macOS
and defers the preview-gated layer until Apple lifts those constraints:

- **Now**: `IndexedEntity`/CoreSpotlight integration (predates the AI Developer Preview,
  independent of it) across Note, Folder, Task and Project entities, on both iOS and the macOS
  companion app.
- **Now**: a `@MainActor` audit/refactor of `IntentService.swift` and `DatabaseManager`, found
  necessary while scoping the Spotlight sync coordinator (see "@MainActor Audit" below).
- **Deferred**: App Schema / `.tool` trait / Siri AI conversational `AppIntent`s.

## Spotlight Indexing — Shared Design (iOS + macOS)

### Indexing is explicit, not automatic

`IndexedEntity` conformance makes an entity indexable; it does not index it. Indexing/removal
happen via `CSSearchableIndex.indexAppEntities(_:)` / `deleteAppEntities(identifiers:)`, called
by a sync coordinator this feature adds (`SpotlightSyncCoordinator` on iOS,
`SpotlightReconciler` + `SpotlightEventSyncCoordinator` on macOS). There is no
`@Property(indexingKey:)` macro surface on these hand-written entity structs — each
`attributeSet` computed property is hand-built from the entity's existing fields.

### One shared implementation, not two

`packages/macos/NoteCoveMacShortcuts` already imports the shared `NoteCoveIntents` Swift package
directly (`import NoteCoveIntents` in `NoteCoveMacShortcutsApp.swift`,
`Sources/Shortcuts/NoteCoveShortcutsMac.swift`, `Sources/Intents/CLIIntentService.swift`) rather
than duplicating entity types, unlike the iOS widget extension. The `SpotlightIndexing` protocol
and its `CSSearchableIndex`-backed implementation live in `NoteCoveIntents` and are reused as-is
by the macOS reconciler/event coordinator — no second implementation.

### Coverage: Note, Folder, Task, Project — all write paths

A single DB-observation hook (iOS: GRDB `ValueObservation` on the existing
`observeAllNotes`/`observeTasks`/`observeProjects`/folders queries) catches local edits, sync,
and intent-driven writes uniformly, rather than instrumenting each write path separately.

### Trash and permanent deletion both de-index

A trashed item is de-indexed immediately, not only on permanent deletion — it should not surface
in system-wide search any more than it surfaces in the app's own main note list.

### Encrypted/locked Storage Directories

See `security/encryption-at-rest.md` for the encryption/locking model this section builds on.
`CSSearchableIndex` writes attributeSet content (title, snippet) into Apple's system-wide,
on-device search index, in the clear, **outside** the app's own encrypted storage — a larger
exposure surface than the local SQLite database (which is already unencrypted on both platforms,
per that ADR's iOS and desktop sections), because Spotlight results can surface through
system-wide search and Siri Suggestions.

Decision:

- **Default**: content belonging to a locked or encrypted Storage Directory is excluded from
  indexing, and de-indexed immediately when the SD transitions to locked.
- **Opt-in**: a single **global** (not per-SD) setting — "index encrypted SDs in Spotlight" —
  lets the user include such content while its SD is unlocked, re-excluded again on lock. The
  rationale: the primary purpose of SD encryption is protecting content in cloud storage, not
  necessarily on the local device, so indexing it locally while unlocked is an acceptable
  trade-off for users who opt in.
- **Paranoid mode**: this setting is forced off and non-interactive whenever paranoid mode is
  active (iOS: `ParanoidMode.isEnabled`, `NoteCove/Utilities/ParanoidMode.swift`; the desktop/
  companion side enforces the equivalent profile-mode check), with no override.

### macOS companion has no direct DB access — new CLI API surface

Unlike iOS, the macOS companion app only sees notes/tasks/folders/projects through Electron's
CLI API (`packages/desktop/src/main/cli-server/cli-server.ts`). Per-item SD encrypted/locked
status and the opt-in setting value were not previously exposed through the bulk-list or
event-stream responses the companion consumes, even though the underlying primitives already
exist server-side (`packages/desktop/src/main/storage/sd-lock-operations.ts`,
`sd-encryption-operations.ts`). This feature adds that exposure so the companion's
`SpotlightReconciler`/`SpotlightEventSyncCoordinator` can enforce the same inclusion/exclusion
policy as iOS. This is the "desktop aspect" anticipated by the original ticket.

## macOS Companion App — Real-Time Sync

The macOS companion gets full real-time Spotlight sync, not periodic reconciliation alone:

- **SSE-streaming transport** replaces whatever polling existed, consuming the desktop's
  existing SSE event system (`integration/event-system.md`).
- **`events.subscribe` auth scope** is added, with re-authentication when a stream is missing
  the scope.
- **`SpotlightReconciler`** does a full bulk-list diff on startup/reconnect (catches anything
  missed while disconnected).
- **`SpotlightEventSyncCoordinator`** consumes the SSE stream incrementally between
  reconciliation passes, including SD lock/unlock events.
- **Login item**: the companion registers itself via `SMAppService.agent` so it relaunches after
  login, at the appropriate lifecycle point (first successful companion-app auth).

## `@MainActor` Audit — `IntentService.swift` and `DatabaseManager`

Scoping the iOS `SpotlightSyncCoordinator` surfaced that `StorageDirectoryManager.shared` and
several `DatabaseManager` CRUD methods are `@MainActor`-isolated without needing to be — they do
not touch UI state, only GRDB-backed reads/writes. A coordinator reacting to DB observations off
the main actor would otherwise force unnecessary main-actor hops. Fix:

- Mark `StorageDirectoryManager.shared` `nonisolated(unsafe)`.
- Relax `DatabaseManager`'s `@MainActor` isolation on GRDB-backed CRUD methods.
- `navigateToNote`/`Task`/`Folder` retain `@MainActor` (they drive UI navigation) — verified by
  a regression test, not just inspection.

## Deferred: App Schema / Siri AI

Apple's conversational Siri-AI `.tool`/`AppSchema` layer is deferred until the Developer Preview
exits preview — see "Scope Decision" above. Revisit once TestFlight-internal-only distribution,
Simulator support and the reported EU restriction are resolved.
