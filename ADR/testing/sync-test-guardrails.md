# Sync Test Guardrails

**Status:** Active
**Date:** 2026-02-26
**Tags:** testing, sync, entity-types, guardrails

## Purpose

Ensure that every syncable entity type has comprehensive E2E sync test coverage, and that adding new entity types or fields doesn't silently break cross-instance synchronization.

This ADR was created after discovering that `virtual-folder` was added as an entity type but was missing from `KNOWN_ITEM_TYPES` in `activity-logger.ts`, causing smart folder sync to silently fail during activity log compaction.

## Automated Enforcement

A CI script (`tools/check-entity-sync-coverage.js`) validates that every entity type in the canonical registry (`packages/shared/src/types/entity-registry.ts`) has corresponding E2E sync test files. This runs as part of `tools/ci-local.js` after the Build step.

A unit test (`packages/shared/src/storage/__tests__/activity-entity-types.test.ts`) validates that all runtime entity type arrays (`knownItemTypes` in `parseActivityLine`, `KNOWN_ITEM_TYPES` in `activity-logger.ts`) include every entity type from the registry.

## When to Read This ADR

- Adding a new entity type (e.g., a new CRDT-synced data type)
- Adding a new field/attribute to an existing entity type
- Modifying sync infrastructure (activity-sync.ts, activity-logger.ts)
- Debugging sync failures where data doesn't replicate across instances

## Checklist: Adding a New Entity Type

When adding a new syncable entity type, update these files in order:

### 1. Entity Registry (source of truth)

- [ ] `packages/shared/src/types/entity-registry.ts` — Add entry to `SYNCABLE_ENTITY_TYPES` with type, label, singleton flag, storage path, and expected test files

### 2. Type Definitions

- [ ] `packages/shared/src/storage/activity-sync.ts` — Add to `ActivityItemType` union (line ~59)
- [ ] `packages/shared/src/storage/activity-logger.ts` — Add to `ItemType` union (line ~22)
- [ ] `packages/shared/src/storage/activity-logger.ts` — Add to `KNOWN_ITEM_TYPES` set (line ~50)
- [ ] `packages/shared/src/storage/deletion-logger.ts` — Add to `ItemType` union **only if the entity is non-singleton** (i.e., each item has its own CRDT files on disk that must be physically removed on other instances). Singleton entities (folder, project, virtual-folder) encode deletions inside their CRDT document and propagate via the activity log — they do NOT get deletion log entries. See `ADR/storage/sync-coordination.md` § "Deletion Log Format" for the full explanation.

### 3. Activity Sync Processing (hardcoded routing)

These files have hardcoded `if/else` branches per entity type — they cannot be auto-validated by CI:

- [ ] `packages/shared/src/storage/activity-sync.ts` — `parseActivityLine()` `knownItemTypes` array (line ~289)
- [ ] `packages/shared/src/storage/activity-sync.ts` — Routing logic in `processActivityEntries()` (lines ~519-552): add branch for new type
- [ ] `packages/shared/src/storage/activity-sync.ts` — `getVectorClockKey()` (lines ~1120-1125): add mapping if singleton

### 4. CRDT Manager & Storage

- [ ] Create manager class (e.g., `SmartFolderManager`) or extend existing one
- [ ] Register in `packages/desktop/src/main/crdt/crdt-manager.ts`
- [ ] Add load/reload methods to CRDT manager interface (`packages/desktop/src/main/crdt/types.ts`)
- [ ] Create storage directory pattern (singleton: `{SD}/{type}/logs/`, sharded: `{SD}/{type}/{shard1}/{shard2}/{id}/logs/`)
- [ ] Integrate activity logger calls in the manager

### 5. IPC Handlers

- [ ] Create handler file in `packages/desktop/src/main/ipc/handlers/`
- [ ] Register in `packages/desktop/src/main/ipc/handlers/index.ts`
- [ ] Add unregistration
- [ ] Update preload API if needed

### 6. SD Watcher Integration

- [ ] `packages/desktop/src/main/sd-watcher-callbacks.ts` — Add reload handling for new type in the file watcher callbacks

### 7. E2E Sync Tests (required by CI)

- [ ] `packages/desktop/e2e/{entity}-sync.spec.ts` — Cross-instance CRUD for all fields
- [ ] `packages/desktop/e2e/cross-machine-sloppy-{entity}-sync.spec.ts` — Cross-machine sync under unreliable cloud conditions (partial file writes, delayed sync) using `FileSyncSimulator` with `partialSyncProbability > 0`. Tests that CRDT operations converge correctly even with sloppy sync.
- [ ] `packages/desktop/e2e/ios-desktop-{entity}-sync.spec.ts` — iOS↔Desktop sync (only if the entity type has iOS support; `entity-registry.ts`'s `expectedSyncTestFiles` is the authoritative per-entity list and may legitimately omit this file for a desktop-only entity type — see the `reference` entity's registry entry for precedent)

### 8. Test Helpers

- [ ] `packages/desktop/e2e/cross-machine-sync-helpers.ts` — Add create/update/delete/list helpers
- [ ] `packages/desktop/e2e/utils/ios-simulator.ts` — Add iOS simulation functions if needed
- [ ] `packages/desktop/e2e/utils/ui-verification-helpers.ts` — Add UI verification helpers

### 9. iOS (if applicable)

- [ ] Swift model, CRDT manager extension, database manager extension
- [ ] iOS bridge operations in `packages/shared/src/ios-bridge/`
- [ ] Update Xcode project references

### 10. iOS Sync Infrastructure (BackgroundSyncService.swift)

These are hardcoded routing paths that must be updated for each new entity type:

- [ ] `syncFromActivity()` — Add handler branch with sequence verification (verify vector clock against expected sequence from activity entry; add to polling group on mismatch)
- [ ] `pollingGroupTick()` — Add handler branch for polling group retry (trigger iCloud download, sync, verify sequences, markPolledAndCheckExit)
- [ ] `verifyActivityLogsOnStartup()` — Add to `knownItemTypes` set
- [ ] `verifyActivityLogsOnStartup()` — Add clockKey mapping (singleton types use a fixed key like `"folders"`, per-item types use the item ID)
- [ ] `verifyActivityLogsOnStartup()` — Load vector clock from sync state table (e.g., `fetchFolderSyncState`) into `vectorClocks` dictionary

## Checklist: Adding a New Field to an Existing Entity

When adding a new field/attribute to an existing entity type:

### 1. CRDT Schema

For **NoteMetadata** fields (notes and tasks), the field registry automates CRDT propagation:

- [ ] Add the field to the `NoteMetadata` interface in `packages/shared/src/types.ts`
- [ ] Add a field descriptor to `NOTE_METADATA_FIELDS` in `packages/shared/src/crdt/field-registry.ts`
  - The CRDT get/set/init are now automatic — no manual changes to `NoteDoc.getMetadata()`, `updateMetadata()`, or `initializeNote()`

For other entity types (folders, projects, smart folders):

- [ ] Update the CRDT document structure (Yjs map keys) manually

### Common steps:

- [ ] Update the IPC handler to read/write the new field
- [ ] Update database cache schema if the field is cached

### 2. Sync Test Coverage

- [ ] Add a cross-instance sync test for the new field in `{entity}-sync.spec.ts`
  - Create on instance A with the field set → verify it appears on instance B
  - Update the field on instance A → verify the change appears on instance B
- [ ] Add an iOS↔Desktop test if the field is synced with iOS
- [ ] If the field has special semantics (e.g., relationships, arrays), add a conflict test in `sync-conflicts.spec.ts`

### 3. Test Helpers

- [ ] Update `cross-machine-sync-helpers.ts` if new IPC calls are needed
- [ ] Update `ios-simulator.ts` if the field needs iOS simulation
- [ ] Update mock implementations in `packages/desktop/src/main/ipc/__tests__/handlers/test-utils.ts`

## Reference

- Entity registry: `packages/shared/src/types/entity-registry.ts`
- CI coverage script: `tools/check-entity-sync-coverage.js`
- Runtime consistency test: `packages/shared/src/storage/__tests__/activity-entity-types.test.ts`
- E2E sync tests: `packages/desktop/e2e/*-sync.spec.ts`
- iOS simulator: `packages/desktop/e2e/utils/ios-simulator.ts`
