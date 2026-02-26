# Questions - Sync Test Coverage

## Relevant Design Documents

- `ADR/testing/README.md` — Testing strategy selection guide
- `ADR/testing/multi-instance.md` — Two Electron instances with shared storage
- `ADR/testing/sloppy-sync.md` — FileSyncSimulator for realistic cloud sync
- `ADR/testing/crdt-inspection.md` — Direct CRDT file validation
- `ADR/testing/ios-testing.md` — iOS-specific testing
- `ADR/testing/e2e-playwright.md` — Playwright E2E patterns
- `ADR/storage/yjs-sync-architecture.md` — Sync architecture
- `ADR/storage/format-design.md` — Storage format spec

## Verification Strategy

This feature is **entirely test code** — no production code changes. The verification strategies that apply:

| Strategy            | Why                                                   |
| ------------------- | ----------------------------------------------------- |
| **multi-instance**  | Core of what we're testing — cross-instance CRDT sync |
| **sloppy-sync**     | Realistic cloud sync delays for cross-instance tests  |
| **crdt-inspection** | Validate CRDT files on disk after operations          |
| **e2e-playwright**  | All tests are Playwright e2e tests                    |
| **ios-testing**     | iOS↔Desktop sync simulation tests                     |

Since this is all test code, verification = "the tests pass and cover the gaps."

## Questions

### 1. Task cross-instance sync — no longer blocked

The old `task-sync.spec.ts` says full cross-instance task sync is blocked on Phase 4-bis (project CRDT sync). But Phase 4-bis is now complete — `task-cross-instance-sync.spec.ts` already has 7 active tests covering basic task create/update/restart sync.

**What's still missing for tasks:**

- Task field-level CRUD coverage (priority, type, color, parent, blockers)
- Task restoration from Recently Deleted across instances
- Task permanent deletion across instances
- iOS↔Desktop task field updates (beyond basic create)

I'll plan to cover these gaps. Does that align with your expectations, or are there specific task sync scenarios you've seen fail?

that aligns with my expectations

### 2. Folder disappearance — targeted testing

You mentioned folders disappearing across restarts. I want to add specific tests for:

- Create folders → restart app → verify folders survive
- Create folders → full sync cycle → verify folders survive
- Create nested folder hierarchy → restart → verify hierarchy intact
- Folders with notes in them → restart → verify folder assignment persists

Should I also test the specific scenario where folders are created on one instance and the other instance restarts? That would test whether the CRDT reload on startup properly reconstructs folder state.

yes - it's been intermittent and for all I know it's because we're developing and schema change this or that could've dumped them. But still.

### 3. Smart folder iOS simulator

The iOS simulator (`ios-simulator.ts`) currently supports notes, folders, tasks, and projects but NOT smart folders. To test iOS↔Desktop smart folder sync, I'll need to add:

- `simulateIOSCreateSmartFolder()`
- `simulateIOSUpdateSmartFolder()`
- `simulateIOSDeleteSmartFolder()`
- `writeSmartFolderCRDTLog()`
- Path helpers for `{SD}/virtual-folders/logs/`

This is new utility code (not production code). I'll plan this as a prerequisite step.

:+1: There should be some semblence of ios code for them though

### 4. Folder restoration

There's no explicit `folder:restore` IPC handler — soft-deleted folders can't be explicitly restored via the API. The only way to "restore" a folder is through CRDT (setting deleted=false).

Should I:

- (a) Skip folder restoration testing since the API doesn't support it
- (b) Test it through CRDT manipulation (simulating another instance restoring the folder)
- (c) Flag this as a missing feature that should be added

a -- there is no hard delete for folders anyway

### 5. Concurrent conflict tests

The inventory identified missing concurrent conflict tests (e.g., two instances rename the same folder simultaneously). These are inherently flaky due to timing. Options:

- (a) Use FileSyncSimulator with controlled delays to make them deterministic
- (b) Skip concurrent conflict tests for now, focus on sequential CRUD coverage
- (c) Write a small subset of conflict tests for the most critical paths (folder rename, note content)

What's your preference?

a

### 6. Scope of "all fields"

For "CRUD for all fields," how exhaustive should I be? For example, tasks have ~15 fields (title, state, priority, type, color, parent, blockers, folder, description, etc.). Options:

- (a) Test every single field individually in cross-instance sync
- (b) Test a representative subset (title, state, priority, relationships) and trust the CRDT handles all fields uniformly
- (c) Test all fields but batch them (update 3-4 fields at once per test)

a - I've had it where one field synced properly and another didn't

### 7. Sloppy-sync usage

Should every cross-instance test use FileSyncSimulator (realistic but slower, ~3-6s delays per sync), or should some use direct shared-SD (faster, tests CRDT correctness without sync delay realism)?

My recommendation: Use direct shared-SD for CRUD correctness tests, and a separate smaller suite with FileSyncSimulator for sync-realism tests.

correct

### 8. Website documentation

This is a testing-only feature — no user-facing changes. No website documentation updates needed.

Also, I want the tests to be e2e -- that is from the ui to make sure things live update -- making sure things replicate properly at the db cache level is important, but I want to make sure that the UIs update with all of these.
