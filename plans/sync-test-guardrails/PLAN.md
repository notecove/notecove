# Sync Test Guardrails

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Answers to Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Design Compliance

- `ADR/testing/README.md` — New ADR added to Active Strategies table per "Adding New Strategies" section ✓
- File naming: `sync-test-guardrails.md` follows kebab-case convention ✓

## Key Decisions

- **Both new types AND new attributes** get guardrails
- **CI script + entity registry** for type-level enforcement, ADR for field-level checklist
- **File existence** is sufficient for CI check (not test count or field coverage)
- **Shared TypeScript file** (`entity-registry.ts`) as canonical type list
- **Unit test** to validate `knownItemTypes` stays in sync with `ActivityItemType`

## Plan Critique (Phase 3) Findings

1. **Live bug found**: `KNOWN_ITEM_TYPES` in `activity-logger.ts:50` was missing `virtual-folder`. Step 2 test caught this; fixed.
2. **TDD fix**: All steps write tests before implementation.
3. **ESM alignment**: CI script uses `.js` with ESM imports matching `ci-local.js` convention.
4. **Hardcoded routing**: `activity-sync.ts` lines 519-552 and `getVectorClockKey` lines 1120-1125 documented in ADR checklist.

## Tasks

- [x] 🟩 **Step 1: Entity Registry**
  - [x] 🟩 Write unit test `entity-registry.test.ts` (RED → GREEN)
  - [x] 🟩 Create `packages/shared/src/types/entity-registry.ts`
  - [x] 🟩 Export from `packages/shared/src/types/index.ts`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: knownItemTypes Sync + Bug Fix**
  - [x] 🟩 Write `activity-entity-types.test.ts` (RED: virtual-folder compaction test fails)
  - [x] 🟩 Fix `KNOWN_ITEM_TYPES` in `activity-logger.ts` to include `virtual-folder` (GREEN)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: CI Coverage Check Script**
  - [x] 🟩 Create `tools/check-entity-sync-coverage.js` (ESM)
  - [x] 🟩 Verified: passes with all files present, fails when file removed
  - [x] 🟩 Add to `tools/ci-local.js` checks array (after Build, before Rebuild for Node.js)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: ADR — Adding Entity Types and Fields**
  - [x] 🟩 Create `ADR/testing/sync-test-guardrails.md` with complete checklists
  - [x] 🟩 Update `ADR/testing/README.md` index
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: CLAUDE.md Integration**
  - [x] 🟩 Add reference to `ADR/testing/sync-test-guardrails.md` in CLAUDE.md's ADR Context Check section
  - [x] 🟩 Update PLAN.md

## Deferred Items

(None)
