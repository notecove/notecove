---
status: active
date: 2026-04-21
tags: [testing, ci, enforcement, crdt, sync, critical, catalog, skip-detection, coverage]
---

# Critical Test Protection

## Summary

Three-layer protection against test decay for core CRDT, replication, and persistence flows:

1. **Critical Test Catalog** — registry of specific test descriptions that must exist and not be skipped
2. **Skip Detection** — zero-tolerance for `.skip`/`xtest`/`xdescribe`/`XCTSkip` in protected test paths
3. **Coverage Thresholds** — per-file Jest coverage floors for core sync modules

## Background

Replication and persistence are hard correctness guarantees. The risk of "test decay" — where tests protecting these invariants are silently deleted, skipped, or renamed without review — was identified as a gap in the existing CI enforcement infrastructure.

The existing protections (entity sync coverage, CLI endpoint registry) guard against missing test _files_. This ADR addresses the next layer: protecting specific test _cases_ within those files.

## Layer 1: Critical Test Catalog

**Files:**

- `tools/critical-test-catalog.json` — registry of protected tests
- `tools/check-critical-tests.js` — CI enforcement script
- `tools/__tests__/check-critical-tests.test.cjs` — unit tests for the script

**How it works:**

The catalog lists specific `it()` / `test()` descriptions (Jest) or `func testXxx()` function names (XCTest) grouped by file. The CI script reads the catalog and verifies:

1. Each listed file exists
2. Each listed test description/function name appears in the file
3. The test is not prefixed with `x` or `.skip` (for Jest) or converted to disabled (for XCTest)
4. The catalog has at least `minimumEntries` total protected tests (prevents catalog emptying)

**Catalog scope:**

- All property-based tests (`packages/shared/src/storage/__tests__/property-based/`)
- Core unit tests: `activity-sync.test.ts`, `deletion-sync.test.ts`, `activity-logger.test.ts`, `binary-format.test.ts`, `activity-sync-persistent.test.ts`, `crash-recovery.test.ts`
- Core E2E sync specs: `note-sync.spec.ts`, `task-sync.spec.ts`, `cross-machine-sync-*.spec.ts`
- Encryption at rest (added 2026-10-12): `packages/shared/src/crypto/__tests__/{nce1,encrypting-fs-adapter,sd-key-material,sd-transcoder,sd-plaintext-scan,sd-freeze}.test.ts` (format, tamper and wrong-key rejection, nonce uniqueness, torn-tail handling, slot rules, conversion and freeze, plaintext scanner) and the e2e specs `encrypted-sd-{sync,conversion,lifecycle}.spec.ts`. For these files every test is listed, not a sample. `SdKeyRegistry` is tested inside `encrypting-fs-adapter.test.ts`, so it is covered by that entry
- iOS XCTest files: `SequenceVerificationTests.swift`, `CustomStateSyncTests.swift`, `FeatureParityIntegrationTests.swift`, `ProjectCRDTTests.swift`, `SmartFolderCRDTTests.swift`, `SDWriteRoutingTests.swift`

**Rename tolerance is intentional.** If a protected test is renamed, this script fails CI, forcing an explicit catalog update. This is a code-review surface, not a nuisance.

**Adding a new test to the catalog:**

Add an entry to `tools/critical-test-catalog.json` under the appropriate file. Use `type: "jest"` for TypeScript test files and `type: "xctest"` for Swift XCTest files.

**Removing a test from the catalog:**

Only remove a test from the catalog when it is intentionally deleted or permanently skipped (e.g., a confirmed known bug). Document the reason in the commit message.

## Layer 2: Skip Detection

**Files:**

- `tools/check-no-skip-critical.js` — CI enforcement script
- `tools/__tests__/check-no-skip-critical.test.cjs` — unit tests

**How it works:**

Scans a protected set of directories and files for skip patterns. Reports file and line number for each violation.

**Jest patterns detected:** `it.skip(`, `test.skip(`, `describe.skip(`, `xit(`, `xtest(`, `xdescribe(`

**XCTest patterns detected:** `XCTSkip(`, `XCTSkipIf(`, `XCTSkipUnless(`

**Protected scope:** Property-based tests and core unit tests (zero-tolerance). The encryption crypto unit tests, the three encrypted-SD e2e specs, the iOS-simulator encrypted-SD sync spec (`ios-encrypted-sd-sync.spec.ts`) and the iOS encrypted-SD gateway, CRDT and sloppy-sync XCTests are also in scope. E2E specs and some iOS files are excluded from skip detection because they may have legitimate documented skips (known bugs with comments, conditional XCTSkip in test bodies). Those files are still covered by the catalog checker.

**Adding a legitimate documented skip:**

If a test must be skipped due to a known bug:

1. Remove it from `PROTECTED_PATHS` in `check-no-skip-critical.js` if the file is in scope
2. Remove it from the catalog in `critical-test-catalog.json`
3. Add a comment in the source file explaining the bug and linking to a ticket
4. Fix the bug and restore the test as soon as possible

## Layer 3: Coverage Thresholds

**File:** `packages/shared/jest.config.js` — `coverageThreshold`

Per-file coverage floors for core sync modules. Set 3 points below the measured baseline to create a floor without failing on minor fluctuations.

| File                              | Statements | Branches | Functions | Lines | Baseline Date |
| --------------------------------- | ---------- | -------- | --------- | ----- | ------------- |
| `activity-sync.ts`                | 73%        | 65%      | 76%       | 75%   | 2026-04-21    |
| `deletion-sync.ts`                | 88%        | 78%      | 97%       | 91%   | 2026-04-21    |
| `activity-logger.ts`              | 94%        | 83%      | 97%       | 96%   | 2026-04-21    |
| `binary-format.ts`                | 96%        | 89%      | 97%       | 96%   | 2026-04-21    |
| `crypto/nce1.ts`                  | 96%        | 92%      | 96%       | 96%   | 2026-10-12    |
| `crypto/encrypting-fs-adapter.ts` | 89%        | 78%      | 96%       | 93%   | 2026-10-12    |
| `crypto/sd-key-material.ts`       | 86%        | 73%      | 95%       | 94%   | 2026-10-12    |
| `crypto/sd-key-registry.ts`       | 94%        | 78%      | 91%       | 96%   | 2026-10-12    |
| `crypto/sd-plaintext-scan.ts`     | 96%        | 94%      | 96%       | 96%   | 2026-10-12    |
| `crypto/sd-transcoder.ts`         | 94%        | 87%      | 96%       | 95%   | 2026-10-12    |

Coverage thresholds are enforced when running `pnpm test:coverage` (the full CI coverage step). They are NOT enforced during the regular `pnpm test` run.

**Updating thresholds:** When coverage legitimately drops (e.g., a new code path is added that isn't yet tested), update the threshold after adding the tests. Never lower the threshold without also adding coverage.

## CI Integration

Both CI scripts are registered in `tools/ci-local.js` and run after the build and existing coverage checks:

```
... Build ...
Entity Sync Coverage
CLI Endpoint Sync Coverage
Critical Test Catalog          ← new
Critical Test Skip Detection   ← new
Rebuild for Node.js
Unit Tests (includes coverage thresholds when run with --coverage)
...
```

## Relationship to Other ADRs

- `ADR/testing/cli-endpoint-sync-coverage.md` — registry + CI script pattern this extends
- `ADR/testing/sync-test-guardrails.md` — entity-type file-level coverage (complementary, not duplicate)
- `ADR/testing/property-testing.md` — property-based tests protected by this ADR
- `ADR/testing/crdt-inspection.md` — CRDT inspection utilities used in protected tests
