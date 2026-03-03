# Task-Note Inconsistency Fix

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Investigation:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Tasks synced via activity logs to a second profile are silently failing, appearing as orphan note records instead of tasks. Root cause is 5 bugs in the sync pipeline that collectively prevent tasks from being correctly imported. See [QUESTIONS-1.md](./QUESTIONS-1.md) for full analysis.

## Tasks

### Phase 1: Bug 1 — Remove empty-content rejection for tasks

The primary bug. Task sync rejects tasks with empty content bodies, but tasks legitimately store their title in metadata (not content), so empty content is valid.

- [x] 🟩 **1.1: Write failing test — task with empty content should sync successfully**
- [x] 🟩 **1.2: Remove `content.length === 0` check from task branch**
- [x] 🟩 **1.3: Verify test passes**
- [x] 🟩 **1.4: Update plan docs**

### Phase 2: Bug 4 — Rename `checkNoteExists` → `checkItemExists` with itemType

- [x] 🟩 **2.1: Write test — `checkItemExists` receives itemType and checks correct sharded path**
- [x] 🟩 **2.2: Update `ActivitySyncCallbacks` interface**
- [x] 🟩 **2.3: Update callback implementation in `sd-watcher-callbacks.ts`**
- [x] 🟩 **2.4: Grep for and update all test mocks for `checkNoteExists`** (none found)
- [x] 🟩 **2.5: Verify tests pass**
- [x] 🟩 **2.6: Update plan docs**

### Phase 3: Bug 3 — Thread `itemType` through `addToPollingGroup`

- [x] 🟩 **3.1: Existing test updated — handoff mock now expects itemType as first arg**
- [x] 🟩 **3.2: Update `onHandoffToPollingGroup` callback signature in `activity-sync.ts`**
- [x] 🟩 **3.3: Update `ActivityCallbackContext` in `sd-watcher-callbacks.ts`**
- [x] 🟩 **3.4: Update `addToPollingGroup` in `sd-watcher-manager.ts`**
- [x] 🟩 **3.5: Updated test mock assertion in `activity-sync.test.ts`**
- [x] 🟩 **3.6: Verify tests pass**
- [x] 🟩 **3.7: Update plan docs**

### Phase 4: Bug 2 — Unified item discovery (`discoverNewNotes` → `discoverNewItems`)

- [x] 🟩 **4.1: Write failing tests — discovery finds tasks in `tasks/` directory**
  - 4 tests: note discovery, task discovery, deletion log filtering, empty-content task discovery
- [x] 🟩 **4.2: Rewrite `note-discovery.ts` with `discoverNewItems`**
  - Refactored into helper functions: `scanShardedDirectory`, `buildDeletedItemSet`, `importNote`, `importTask`
  - Added `discoverNewNotes` as deprecated alias for backward compatibility
- [x] 🟩 **4.3: Callers use alias** — `discoverNewNotes` alias keeps backward compat, no caller changes needed
- [x] 🟩 **4.4: No test mocks to update** (no prior test file existed)
- [x] 🟩 **4.5: Verify tests pass**
- [x] 🟩 **4.6: Update plan docs**

### Phase 5: Bug 5 — SD init handler notes-only scan

**DEFERRED** — See Deferred Items section.

### Phase 6: Final verification

- [x] 🟩 **6.1: Run full CI suite** (format, lint, typecheck, test, iOS build) — all passed
- [x] 🟩 **6.2: Code review of all changes** — clean, no issues
- [x] 🟩 **6.3: Update PLAN.md with final status**

## Design Compliance

| Document                               | Status                                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | **Compliant.** Uses `getShardedPath()` for task path resolution. `tasks/` uses same sharding as `notes/`. |
| `ADR/storage/yjs-sync-architecture.md` | **Compliant.** Activity sync threads `itemType` through all callbacks correctly.                          |
| `ADR/testing/sync-test-guardrails.md`  | **Compliant.** Fixing existing task sync bugs, not adding a new entity type.                              |

## Deferred Items

- **Data repair migration**: User will recreate the dev profile manually. No one-off fix needed.
- **Bug 5 — SD init handler notes-only scan**: The init handler scans `notes/` with a UUID regex, but for sharded directories (current format), top-level entries are single characters — the UUID regex is irrelevant. This bug only affects legacy non-sharded directories. **Pending user approval to defer.**
