# Questions - Sync Test Guardrails

## Relevant Design Documents

- `ADR/testing/README.md` — Testing strategy catalog and selection guide
- `ADR/testing/multi-instance.md` — Two Electron instances with shared storage
- `ADR/testing/sloppy-sync.md` — FileSyncSimulator for realistic cloud sync
- `ADR/testing/crdt-inspection.md` — Direct CRDT file validation
- `ADR/testing/ios-testing.md` — iOS-specific testing
- `ADR/testing/e2e-playwright.md` — Playwright E2E patterns

## Verification Strategy

This feature is **tooling/process** — it adds enforcement mechanisms, not production code. Verification = the guardrails correctly detect missing coverage and the docs are useful.

| Strategy   | Tests                                 | Status   |
| ---------- | ------------------------------------- | -------- |
| Unit Tests | Test the coverage-check script itself | 🟥 To Do |

No sync/CRDT/UI/iOS changes. No website documentation needed.

## Context: What We're Protecting Against

When we added `virtual-folder` as an entity type, we had to touch:

1. **Type definitions**: `ActivityItemType` union, `ItemType` union, `KNOWN_ITEM_TYPES` set
2. **Activity sync processing**: `parseActivityLine()` known types, routing logic, `getVectorClockKey()`
3. **IPC handlers**: New handler file + registration in index.ts
4. **CRDT manager**: New manager class + integration
5. **Storage paths**: New directory pattern (`{SD}/virtual-folders/logs/`)
6. **Sync tests**: E2E cross-instance, iOS↔Desktop, conflict tests
7. **Test helpers**: `cross-machine-sync-helpers.ts`, `ios-simulator.ts`, `ui-verification-helpers.ts`

Missing the `knownItemTypes` entry alone caused smart folder sync to silently fail. We need guardrails that catch this class of omission.

## Questions

### 1. Scope: Entity types vs. attributes/fields

The prompt mentions both "new types" and "new attributes." These are different problems:

- **New entity types** (like adding `virtual-folder`): Requires new test files, new helpers, new IPC handlers. Relatively rare but high-impact when missed.
- **New attributes on existing types** (like adding `priority` to tasks): Requires updating existing sync tests to cover the new field. More frequent, subtler to miss.

I see two complementary approaches:

**For new entity types:** A CI script (`tools/check-entity-sync-coverage.js`) that:

- Reads a canonical entity type registry
- Checks that each entity type has corresponding sync test files
- Fails CI if coverage is missing

**For new attributes:** An ADR/checklist document that:

- Documents the "add a new field" workflow
- Lists every file that needs updating when a field is added
- Gets referenced from CLAUDE.md so AI assistants follow it

Should I plan both, or just focus on one?

both

### 2. Enforcement mechanism preference

I see these options for enforcing entity type sync coverage:

**(a) CI script + entity registry** (Recommended)

- A `tools/check-entity-sync-coverage.js` script added to `tools/ci-local.js`
- Reads from a canonical `ENTITY_TYPES` definition
- Checks for existence of `{entity}-sync.spec.ts`, `ios-desktop-{entity}-sync.spec.ts`, and helper functions
- Fails CI with clear error message about what's missing
- Pros: Simple, fast, clear errors, runs in existing CI pipeline
- Cons: Only checks file existence, not test quality

**(b) ADR + CLAUDE.md checklist only** (Lightweight)

- Document the complete checklist in an ADR
- Reference it from CLAUDE.md
- Rely on developer/AI discipline to follow it
- Pros: Zero code, no maintenance
- Cons: No enforcement, easy to forget

**(c) TypeScript exhaustive switch pattern**

- Use the `ActivityItemType` union with an exhaustive switch in a test file
- TypeScript compiler errors if a new type is added without handling
- Pros: Compile-time enforcement
- Cons: Only catches type addition, not test file creation

a seems good. Maybe backed up by an ADR also (the /feature skill instructs claude to check ADRs for applicability).

### 3. What constitutes "covered"?

For the CI check, what should "has sync test coverage" mean for an entity type?

**(a) File existence only**: Check that `{entity}-sync.spec.ts` and `ios-desktop-{entity}-sync.spec.ts` exist
**(b) File existence + minimum test count**: Parse the spec files and verify they have at least N test cases
**(c) Field-level coverage tracking**: Maintain a list of fields per entity type and check each has a test

My recommendation is (a) for the CI script — file existence is easy to check and catches the "completely forgot to write tests" case. Field-level coverage is better handled by code review and the checklist/ADR.

a

### 4. Where should the canonical entity type list live?

Options:

- **(a)** In the CI script itself (simplest, but duplicates the TypeScript types)
- **(b)** In a shared TypeScript file that both runtime code and the CI script reference
- **(c)** In the ADR documentation (human-readable but not machine-enforceable)

My recommendation is (b) — a shared file like `packages/shared/src/types/entity-registry.ts` that exports entity metadata. The CI script imports it, and runtime code can also use it for validation.

agree - b

### 5. Should this cover the `knownItemTypes` gap specifically?

The `virtual-folder` bug was specifically about `knownItemTypes` in `parseActivityLine()` being out of sync with the `ActivityItemType` union. Should I add a unit test that validates these two are in sync? This would be a simple test:

```typescript
it('knownItemTypes includes all ActivityItemType values', () => {
  // Validate the runtime array matches the type union
});
```

This is orthogonal to the sync test coverage question but directly addresses the bug we found.

yes please add.
