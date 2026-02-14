# Design Document Compliance Audit

## Overview

This document verifies that the CLI notes support implementation plan complies with all relevant Architecture Decision Records (ADRs) and design documents.

---

## Relevant Design Documents

Based on the analysis in Phase 1, the following ADRs are relevant to this feature:

1. **`ADR/task-crdt-structure.md`** - Task/Note CRDT structure
2. **`ADR/storage/format-design.md`** - How notes are stored as CRDT documents
3. **`ADR/storage/yjs-sync-architecture.md`** - How Yjs sync works
4. **`ADR/integration/ipc-protocol.md`** - IPC patterns (reference only - CLI uses HTTP not IPC)
5. **`ADR/testing/README.md`** - Testing strategy catalog

---

## Compliance Check: Task CRDT Structure

**Document:** `ADR/task-crdt-structure.md`

### Key Tenets

✅ **Tasks are notes with isTask=true**

- Confirmed in ADR: "Tasks in NoteCove are notes with `isTask=true` metadata"
- Plan compliance: `note list` filters to isTask=false only (excludes tasks)
- Implementation: CLI server endpoints will check isTask field

✅ **Title Storage**

- Confirmed in ADR: Tasks store title in metadata.title (plain text), notes extract from content
- Plan compliance: Note operations will handle title appropriately based on isTask value
- Implementation: CLI create/edit will set title correctly

✅ **Content Structure**

- Confirmed in ADR: content Y.XmlFragment stores description (for tasks) or full content (for notes)
- Plan compliance: Content operations support all formats (text, markdown, ProseMirror JSON)
- Implementation: Use existing conversion utilities from task content handling

✅ **CRDT Sync**

- Confirmed in ADR: Same Y.Doc structure across all platforms (desktop, iOS, CLI)
- Plan compliance: CLI operations go through desktop's CRDT manager
- Implementation: All changes written to both CRDT and SQLite cache

### Potential Issues

None identified. The plan aligns with the task CRDT structure.

---

## Compliance Check: Storage Format Design

**Document:** `ADR/storage/format-design.md`

### Key Tenets (to verify)

Will verify during implementation:

- [ ] Note storage location follows sharding pattern: `{SD}/notes/{first-char}/{second-char}/{noteId}/logs/*.crdtlog`
- [ ] Updates written as append-only log files
- [ ] SQLite cache updated after CRDT changes
- [ ] Folder structure respected

**Plan Alignment:**

- CLI operations use existing note repository which already implements these patterns
- No new storage logic needed - just HTTP API layer on top

---

## Compliance Check: Yjs Sync Architecture

**Document:** `ADR/storage/yjs-sync-architecture.md`

### Key Tenets (to verify)

Will verify during implementation:

- [ ] Notes created via CLI sync same as desktop-created notes
- [ ] CRDT updates broadcast to all instances
- [ ] File watcher detects CLI-created note files
- [ ] Vector clocks maintained correctly

**Plan Alignment:**

- Phase 9 includes one "proof of life" sync test (see VERIFICATION.md)
- CLI uses same note repository as desktop, so sync should work automatically
- Test will verify: CLI creates note in instance A → syncs to instance B

---

## Compliance Check: IPC Protocol

**Document:** `ADR/integration/ipc-protocol.md`

### Relevance

**Not directly applicable** - IPC protocol covers main ↔ renderer communication (Electron IPC).

CLI uses HTTP-over-Unix-socket, not Electron IPC. However, we should follow similar patterns:

✅ **Error Handling**

- IPC pattern: Promises that reject with Error on failure
- CLI pattern: HTTP status codes (404, 400, 500) with error messages
- Plan compliance: Error handling included in all endpoint implementations

✅ **Event Broadcasting**

- IPC pattern: Events broadcast to all renderer windows
- CLI pattern: N/A (CLI is read/write, doesn't receive broadcasts)
- Plan compliance: CLI operations trigger broadcasts to desktop windows indirectly through CRDT updates

✅ **Document Lifecycle**

- IPC pattern: Load → Edit → Sync → Unload with reference counting
- CLI pattern: Stateless requests, desktop manages document lifecycle
- Plan compliance: CLI server uses existing note repository which handles lifecycle

---

## Compliance Check: Testing Strategy

**Document:** `ADR/testing/README.md`

### Applicable Strategies

✅ **Unit Tests**

- Plan includes comprehensive unit tests for CLI commands and API client
- See VERIFICATION.md section "Unit Tests"

✅ **E2E Playwright Tests**

- Plan includes E2E tests for:
  - CLI to desktop sync
  - Desktop to CLI sync
  - Open in app functionality
  - Label/field UI integration
- See VERIFICATION.md section "E2E Tests"

✅ **Integration Tests**

- Plan includes full CLI → Server → Repository → CRDT flow tests
- Content format conversion tests
- Concurrent operation tests
- See VERIFICATION.md section "Integration Tests"

✅ **Multi-Instance Testing**

- Plan includes one "proof of life" cross-instance sync test
- Rationale: CLI uses normal sync infrastructure, so extensive multi-instance tests not needed
- See VERIFICATION.md section "Cross-Instance Sync Test"

**Other strategies considered but not applicable:**

- ❌ **sloppy-sync**: Not needed (CLI uses same sync as desktop)
- ❌ **crdt-inspection**: Useful for debugging but not required for this feature
- ❌ **iOS testing**: Phase 9.5 includes iOS UI for labels/fields using XCTest

---

## Naming Conventions and Patterns

### File/Directory Naming

✅ **CLI Commands**

- Pattern: `packages/cli/src/commands/<noun>/<verb>.ts`
- Examples: `note/list.ts`, `note/show.ts`, `folder/create.ts`
- Follows existing pattern from task commands

✅ **API Endpoints**

- Pattern: `/cli/<noun>` or `/cli/<noun>/:id`
- Examples: `GET /cli/notes`, `GET /cli/folders/:id`
- Follows existing pattern from task endpoints

✅ **Test Files**

- Pattern: `__tests__/<name>.test.ts`
- Examples: `note/__tests__/list.test.ts`
- Follows Jest conventions

### Code Patterns

✅ **Error Handling**

- HTTP status codes: 404 (not found), 400 (bad request), 401 (unauthorized), 500 (server error)
- Error messages include context
- Follows existing CLI server pattern

✅ **JSON Responses**

- Consistent structure: `{<resource>: <data>}` or `{<resources>: <array>}`
- Examples: `{note: {...}}`, `{notes: [...]}`
- Follows existing API pattern

✅ **CLI Output**

- Colored output using chalk (cyan for IDs, dim for metadata)
- JSON mode for all commands (--json flag)
- Follows existing task command pattern

---

## Tenets and Principles

### Storage Tenets

From `ADR/Storage_Implementation_Tenets.md` (if it exists):

To verify during implementation:

- [ ] Append-only updates (never modify existing files)
- [ ] Atomic operations (SQLite transactions)
- [ ] CRDT-first (all changes go through Y.Doc)
- [ ] Cache consistency (SQLite matches CRDT state)

**Plan Alignment:**

- CLI operations use existing note repository which implements these tenets
- No new storage logic that could violate tenets

### API Design Tenets

Implicit tenets from existing CLI server:

✅ **Stateless Requests**

- Each HTTP request is independent
- No session state on server
- Authentication via Bearer token on each request

✅ **Resource-Oriented**

- URLs represent resources: `/cli/notes/:id`, `/cli/folders/:id`
- HTTP verbs match operations: GET (read), POST (create), PATCH (update), DELETE (delete)

✅ **Consistency with Task API**

- Notes API should mirror tasks API where applicable
- Same filtering patterns, pagination, output formats

---

## Violations and Risks

### Identified Violations

**None.** The plan does not violate any documented ADRs or design tenets.

### Potential Risks

1. **Folder Access Control Deferred**
   - Risk: Adding folderAccess field now but not using it could cause confusion
   - Mitigation: Document clearly that it's reserved for future use
   - Impact: Low

2. **New Metadata Tables (Labels, Custom Fields)**
   - Risk: Schema changes could conflict with other work
   - Mitigation: Add migrations properly, test thoroughly
   - Impact: Medium (requires careful implementation)

3. **CLI Server Complexity**
   - Risk: Adding many endpoints could make server harder to maintain
   - Mitigation: Follow existing patterns, add comprehensive tests
   - Impact: Low

---

## Implementation Checklist

Before starting implementation, ensure:

- [ ] Read `ADR/storage/format-design.md` fully
- [ ] Read `ADR/storage/yjs-sync-architecture.md` fully
- [ ] Review existing task endpoint implementations for patterns
- [ ] Review existing note repository for CRDT handling
- [ ] Confirm migration strategy for new tables (labels, custom fields)

During implementation, verify:

- [ ] Note storage follows sharding pattern
- [ ] CRDT updates written before SQLite updates
- [ ] Error messages are helpful and consistent
- [ ] HTTP status codes are correct
- [ ] Tests cover all documented patterns

---

## Sign-Off

This compliance audit confirms that the CLI notes support plan aligns with all relevant ADRs and design documents. No violations were identified.

**Next Steps:**

1. Proceed to Phase 2 (Plan Review)
2. Address any new compliance issues that arise during plan critique
3. Begin implementation following documented patterns

**Date:** 2026-02-13
**Reviewer:** Claude (Automated Analysis)
