# Questions — Review Fixes Deferred Items

## Relevant Design Documents

- `ADR/storage/format-design.md` — relevant to LOW-2 (vector clock parsing), LOW-3 (crash recovery offsets)
- `ADR/architecture/data-flow.md` — relevant to MED-7 (iOS CRDT loading for breadcrumbs)
- `ADR/integration/ipc-protocol.md` — relevant to MED-3 (IPC type safety)
- `ADR/testing/README.md` — relevant to LOW-9, LOW-10 (test quality)

## Items to Drop (Not Actually Issues)

Based on analysis, these items from the original list should be dropped:

| Item       | Reason                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------ |
| **MED-15** | `restoreTask` doesn't exist anywhere in the codebase                                       |
| **LOW-11** | `dayjs` is not in any package.json; only `date-fns` is used                                |
| **LOW-12** | All 20 `sdURL` bindings in CRDTManager+Tasks.swift are actively used in guard-let patterns |
| **LOW-15** | IPC handler test boilerplate is already centralized in `test-utils.ts` (678 lines)         |
| **LOW-9**  | Cannot locate a skipped CRDT race condition test anywhere in the test suite                |
| **LOW-10** | Cannot locate a test that copies a private function                                        |

**Q1:** Do you agree with dropping these 6 items? Or do you recall specific locations for LOW-9/LOW-10 that I should look harder for?

drop them, that's fine

## Scope Concerns

### God File Decomposition (ARCH-2, ARCH-3, ARCH-4)

These are massive refactors:

- **ARCH-2** (`index.ts`): 1,683 lines → ~6 modules
- **ARCH-3** (`App.tsx`): 1,818 lines, 58 state variables → ~8 hooks + sub-components
- **ARCH-4** (`DatabaseManager.swift`): 2,210 lines, 14 migrations

Each is a multi-day effort with high regression risk.

**Q2:** Should we tackle these one at a time in separate sub-branches (so we can commit/test between each), or all together?

do them one at a time, with ample testing between them -- we have a lot already, but writing more before the refactor may be appropriate

### Cross-Platform Alignment (ARCH-5, ARCH-6)

- **ARCH-5** (schema divergence: iOS v14 vs desktop v26): This is a design problem, not just a code fix. It needs a compatibility strategy.

- **ARCH-6** (40-50 file changes per new field): This needs a codegen or protocol solution.

**Q3:** For ARCH-5 and ARCH-6, are you looking for an actual solution now, or just a design document/ADR describing the approach for future implementation?

It would be better if the schemas were the same -- more shared code, keeps cross platform feature dev simpler.

As to 6, some kind of fix for this would be really good to have

### MED-4: @tiptap/suggestion Version Mismatch

Shared has v2.11.5, desktop has v3.14.0. Upgrading shared to v3 could be a breaking change.

**Q4:** Should we upgrade shared to v3 (matching desktop), or is there a reason for the version split?

upgrade shared to v3. There's not a good reason for the version split - it was accidental

### MED-12: CORS Security

`origin: true` + `credentials: true` on the web server. This is a genuine security concern but the web server is for local network access only.

**Q5:** Should we restrict CORS to localhost origins only, or does the local network use case require broader access (e.g., other devices on the LAN)?

localhost origins only for now -- it's still very much a hidden feature, and flagged off by default.

### MED-7: iOS NoteListView CRDT Loading

The agent couldn't confirm this is actually happening — `allFolderInfos` appears to come from database observables, not CRDT.

**Q6:** Do you recall the specific code path where this ADR violation occurs, or should we verify and potentially drop this item?

If it's not happening any more, can drop MED-7

### LOW-13: \_Concurrency.Task — 120+ Instances

This is pervasive. The `Task` model shadows Swift's `Task`, forcing `_Concurrency.Task` everywhere. The proper fix is renaming the model (e.g., to `ProjectTask` or `NCTask`), which would be a massive rename across the iOS codebase.

**Q7:** Is the model rename worth doing now, or should we defer it? It would touch virtually every Swift file.

let's do it now

In general, any large fixes, changes, etc. I want done _before_ public beta. Right now, at worst I screw myself. I don't want to screw users.

## Verification Strategy

| Strategy            | Items                             | Tests                                                                       |
| ------------------- | --------------------------------- | --------------------------------------------------------------------------- |
| Unit tests          | LOW-1, LOW-2, LOW-4, MED-8, MED-9 | New tests for perf, error handling, validation, stale closure, cancellation |
| Existing test suite | ARCH-2, ARCH-3, ARCH-8, MED-2     | Run existing tests to verify refactors don't break anything                 |
| iOS build           | ARCH-4, MED-10, MED-11, LOW-13    | Xcode build + existing XCTests                                              |
| Type checking       | MED-3, MED-5, MED-14, LOW-14      | `pnpm typecheck` validates type safety improvements                         |
| Manual              | MED-12                            | Verify CORS headers with curl                                               |
