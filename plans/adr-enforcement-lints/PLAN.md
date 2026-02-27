# ADR Enforcement Lints — Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)

## Decisions

- **Q1**: Origin filtering → Option 1 (lint Y.applyUpdate in specific dirs must include origin) + Option 3 (applyLogFileWithTracking lint)
- **Q2**: Fix test-server.ts violations (change `'default'` → `'content'`)
- **Q3**: Node.js script (`tools/lint-adr-rules.js`)
- **Q4**: CI placement after ESLint step

## Rules Summary

| #   | Rule                     | ADR                              | Pattern                            | Violation                                            |
| --- | ------------------------ | -------------------------------- | ---------------------------------- | ---------------------------------------------------- |
| 1   | Fragment name            | storage/supplemental.md          | `getXmlFragment(x)`                | `x` is not `'content'` (prod code only)              |
| 2   | ClientID reuse           | storage/yjs-sync-architecture.md | `new Y.Doc({...})`                 | Options include `clientID`                           |
| 3   | Y.applyUpdate origin     | storage/yjs-sync-architecture.md | `Y.applyUpdate(a, b)`              | Missing 3rd arg in `crdt/`, `ios-editor/` dirs       |
| 4   | applyLogFileWithTracking | storage/yjs-sync-architecture.md | `applyLogFile(` not `WithTracking` | TS callers in sync paths should use tracking version |
| 5   | IPC namespace            | integration/ipc-protocol.md      | `ipcRenderer.invoke/send`          | Used outside `preload/` directory                    |

## Tasks

- [x] 🟩 **Step 1: Write tests for the lint script**
  - [x] 🟩 Create `tools/__tests__/lint-adr-rules.test.cjs` with 25 test cases
  - [x] 🟩 RED phase verified (9 failures, 16 passes with stub)

- [x] 🟩 **Step 2: Implement the lint script**
  - [x] 🟩 Create `tools/lint-adr-rules.js` (ESM) with 5 rules
  - [x] 🟩 Nested-parens fix for `apply-update-origin` rule (counts top-level commas)
  - [x] 🟩 Support `// adr-lint-ignore: <rule-name>` inline suppression
  - [x] 🟩 GREEN phase verified (25/25 tests pass)

- [x] 🟩 **Step 3: Fix existing violations**
  - [x] 🟩 Fixed test-server.ts `'default'` → `'content'` (2 occurrences)
  - [x] 🟩 Added suppression for legitimate `applyLogFile` call in note-operations.ts:189
  - [x] 🟩 Codebase lint: 0 violations

- [x] 🟩 **Step 4: CI integration**
  - [x] 🟩 Added `lint:adr` script to root package.json
  - [x] 🟩 Added "ADR Rules Lint" step to `tools/ci-local.js` and `ci-local-fast.js` after Lint step

- [x] 🟩 **Step 5: Verification & cleanup**
  - [x] 🟩 25/25 lint unit tests pass
  - [x] 🟩 Codebase lint passes (0 violations)
  - [x] 🟩 Removed unused `statSync` import
  - [x] 🟩 Code review complete

## Deviations from Plan

- Script is `.js` (ESM) not `.ts` — matches existing tools convention (ci-local.js, etc.)
- Test file is `.cjs` — matches existing tools test convention (jest.config.cjs requires it)
- CI step uses `node tools/lint-adr-rules.js` directly instead of `pnpm lint:adr` (pnpm workspace resolution issue)

## Design Compliance

- **ADR/storage/supplemental.md**: Rule 1 enforces fragment name = `'content'`
- **ADR/storage/yjs-sync-architecture.md**: Rules 2, 3, 4 enforce clientID, origin, tracking
- **ADR/integration/ipc-protocol.md**: Rule 5 enforces typed API usage
- **ADR/architecture/data-flow.md**: Referenced as implementation pattern (existing lint)
