# Questions - ADR Enforcement Lints

## Relevant Design Documents

- `ADR/storage/supplemental.md` — Fragment name rule (`'content'` not `'default'`)
- `ADR/storage/yjs-sync-architecture.md` — ClientID reuse prevention, origin filtering
- `ADR/integration/ipc-protocol.md` — IPC namespace convention
- `ADR/architecture/data-flow.md` — Existing lint (reference implementation)

## Current State Findings

Before asking questions, here's what I found scanning the codebase:

| Lint             | Current Violations                                                                                        | Notes                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Fragment name    | **2 violations** in `packages/desktop/src/main/web-server/test-server.ts` (lines 20, 118 use `'default'`) | All other ~100+ uses correctly use `'content'`                   |
| ClientID         | **0 violations**                                                                                          | All `new Y.Doc({...})` calls only pass `guid`, never `clientID`  |
| IPC raw access   | **0 violations** in renderer                                                                              | All `ipcRenderer` usage is correctly in `preload/` directory     |
| Origin filtering | **Complex** — see question below                                                                          | Many `Y.applyUpdate` calls without origin, but context-dependent |

## Questions

### Q1: Lint #3 (Origin Filtering) — Scope Reduction

The origin filtering rule from the ADR is nuanced:

- **Renderer** update handlers must check origin before processing (ignore `'load'`, `'remote'`)
- **Main** must skip handleUpdate for origin `'ipc'`

This is hard to lint generically because:

- Many `Y.applyUpdate()` calls legitimately omit the origin (loading snapshots, storage managers, test code, iOS bridge operations)
- The rule is really about **update handler behavior**, not about `Y.applyUpdate` call sites
- Checking that every `doc.on('update', ...)` handler filters origin would require semantic AST analysis

**Options:**

1. **Lint that `Y.applyUpdate` in specific directories always includes an origin** (e.g., `crdt/` classes, `ios-editor/`, renderer hooks) — ignore storage managers, tests, scripts
2. **Just lint the doc class `applyRemoteUpdate` methods** — verify they always pass origin through
3. **Skip this lint** and replace it with something simpler like the `applyLogFileWithTracking` lint (grep for bare `applyLogFile(` without `WithTracking` in sync paths)
4. **Keep it but make it a test** instead of a lint — write a targeted test that verifies specific handler files check origin

Which approach do you prefer?

give me pros and cons with the intent that I want to check for this. Whether test or lint, I don't have a strong preference because either will pick up the problem

### Q2: Fragment Name Lint — test-server.ts Violations

Found 2 real violations in `test-server.ts` (web server test endpoint). Should I:

1. Fix these as part of this PR (change `'default'` → `'content'`)
2. Add `test-server.ts` to an allowlist (maybe it uses `'default'` intentionally for testing?)

How about 1 and run tests to ensure the change doesn't break anything

### Q3: Implementation Approach — Shell Script vs Node.js

The existing iOS data-flow lint is a Swift AST parser (heavy, but needed for Swift). For these TypeScript lints, the checks are all grep/regex-based. Options:

1. **Single shell script** (`tools/lint-adr-rules.sh`) with multiple grep checks — simple, matches `lint-ios-data-flow.sh` pattern
2. **Node.js script** (`tools/lint-adr-rules.ts`) — more structured, can use glob patterns, better error messages
3. **Separate scripts per lint** — more modular but more CI overhead

I'm leaning toward **option 2** (Node.js) since it gives better output formatting and is easier to add new rules to. Thoughts?

2 sounds reasonable

### Q4: CI Integration

The existing iOS lint runs after iOS Build in CI. These TypeScript lints should run:

1. **After the existing "Lint" step** (ESLint) — groups all linting together
2. **After iOS Data Flow Lint** — groups all ADR lints together
3. **As a separate step before Unit Tests** — catches violations early

I'd suggest option 1 (after ESLint). What do you think?

1 sounds good enough

## Verification Strategy

These lints are themselves the enforcement mechanism, so verification is:

1. **Unit tests for the lint script itself** — test with synthetic code snippets containing violations and clean code
2. **Integration test** — run the lint against the actual codebase, verify expected results
3. **CI gate** — lint must pass before commit

No website documentation changes needed (internal tooling).
