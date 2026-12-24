---
status: active
date: 2026-04-04
tags: [testing, cli, sync, cross-machine, enforcement, registry]
---

# CLI Endpoint Sync Coverage

## Summary

Every mutating CLI endpoint — one that writes to CRDT-backed state — must have
a corresponding cross-machine E2E sync test. This ADR documents the registry-based
enforcement mechanism that makes omitting a test a startup-time failure.

## Background

CLI endpoints write changes over HTTP-over-Unix-socket. It is possible to implement
an endpoint that writes to SQLite but not to CRDT. Such an endpoint:

- Appears to work locally (SQL cache is updated, UI shows the change)
- Does NOT replicate to other desktop instances (activity log polling misses it)
- Does NOT sync to iOS (file-based CRDT sync never fires)

This class of bug is silent and hard to detect by code review alone. A March 2026
audit found several such endpoints that had been SQL-only for weeks. The fix is
mechanical enforcement: tests must exist, and their existence must be verified by CI.

## The Registry

**Location:** `packages/desktop/src/main/cli-server/cli-endpoint-registry.json`

A JSON array of every mutating CLI endpoint:

```json
[
  {
    "method": "POST",
    "path": "/cli/notes",
    "crossMachineTestFile": "cli-note-sync.spec.ts",
    "description": "Create note"
  },
  ...
]
```

**Rules:**

- Only CRDT-backed endpoints are listed. Non-mutating and infrastructure endpoints
  (`/cli/auth`, `/cli/open`, `/cli/tools/reindex-indexes`, `/cli/storage-dirs`,
  `/instance/open-file`) are excluded.
- Each entry must name a cross-machine test file in `packages/desktop/e2e/`.
- Multiple endpoints can share a test file (grouped by entity type).

## Enforcement: Startup Check

`packages/desktop/src/main/cli-server/cli-server.ts` exports
`assertMutatingEndpointInRegistry(method, path)`.

The line immediately before every `fastify.post/patch/put/delete` for a mutating
endpoint calls this function:

```typescript
assertMutatingEndpointInRegistry('POST', '/cli/notes');
fastify.post<{ ... }>('/cli/notes', async (request, reply) => {
  // ...
});
```

If the endpoint is not in the registry, this throws at server startup — before any
requests are accepted. Adding a new mutating endpoint without a registry entry causes
the app to fail to start and all tests to fail.

A unit test (`cli-server/__tests__/cli-endpoint-registration.test.ts`) additionally
verifies that every registry entry has a corresponding registered Fastify route.

## Enforcement: CI Script

**Location:** `tools/check-cli-endpoint-sync-coverage.js`

Reads `cli-endpoint-registry.json` directly (no build step required) and checks
that `packages/desktop/e2e/{crossMachineTestFile}` exists for each entry.

Exits non-zero if any are missing. Runs as part of `tools/ci-local.js` after the
Build step.

## Cross-Machine Test Pattern

Cross-machine tests follow the pattern established in `e2e/cli-task-sync.spec.ts`:

1. Two Electron instances share a storage directory (`mkdtempSync`)
2. CLI HTTP request to instance 1's Unix socket mutates state
3. `expect(async () => { verify on instance2 }).toPass({ timeout: 60000 })`

Test files by entity type:

| Entity      | File                              |
| ----------- | --------------------------------- |
| Notes       | `e2e/cli-note-sync.spec.ts`       |
| Tasks       | `e2e/cli-task-sync.spec.ts`       |
| Folders     | `e2e/cli-folder-sync.spec.ts`     |
| Projects    | `e2e/cli-project-sync.spec.ts`    |
| Comments    | `e2e/cli-comment-sync.spec.ts`    |
| Attachments | `e2e/cli-attachment-sync.spec.ts` |

## Adding a New Mutating Endpoint

1. Add an entry to `cli-endpoint-registry.json` with a `crossMachineTestFile`
2. Add `assertMutatingEndpointInRegistry('METHOD', '/cli/path');` before the
   `fastify.method(...)` call in `cli-server.ts`
3. Add a test to the named `crossMachineTestFile` that:
   - Calls the endpoint via HTTP on instance 1
   - Verifies the change appears on instance 2 via `expect(...).toPass({ timeout: 60000 })`
4. CI will verify the test file exists

If step 1 or 2 is omitted, the app will fail to start (step 2 throws) or CI will
fail (step 1 triggers the coverage check).

## Reference

- Registry: `packages/desktop/src/main/cli-server/cli-endpoint-registry.json`
- Assertion: `packages/desktop/src/main/cli-server/cli-server.ts` — `assertMutatingEndpointInRegistry()`
- Unit tests: `packages/desktop/src/main/cli-server/__tests__/cli-endpoint-registry.test.ts`
- Unit tests: `packages/desktop/src/main/cli-server/__tests__/cli-endpoint-registration.test.ts`
- CI script: `tools/check-cli-endpoint-sync-coverage.js`
- Related: `ADR/integration/ipc-protocol.md` (CLI Mutation Tenet: CRDT before SQL)
- Related: `ADR/storage/object-creation-lifecycle.md` (mutation invariant and audit)
- Related: `ADR/testing/sync-test-guardrails.md` (entity-type sync coverage pattern)
