# Investigation: Task Appearing as Note Across Profiles

## Summary of Findings

Task `21femg5kam33rerc1c42xf7wgr` (NOTE-21f) exists correctly in the prod profile (`aqqnyk7661b04vc3mgw8qv0ve0`) with both a `notes` row and a `tasks` row. In the dev profile (`ch6g9txw0sfbka6bphqkfnkkwa`), it exists as ONLY a `notes` row (no `tasks` row), with title "Untitled" and empty content.

**Key data points:**

- Prod profile: `notes` row (title="Renamed folder, didn't update the task card's folder paths", empty content) + `tasks` row ✓
- Dev profile: `notes` row (title="Untitled", empty content), NO `tasks` row ✗
- CRDT files exist ONLY in `tasks/2/1/21femg5kam33rerc1c42xf7wgr/` (not in `notes/`)
- Activity log correctly has `task|21femg5kam33rerc1c42xf7wgr|1/2/3` entries
- This affects 6 tasks total (not just this one) — tasks in prod but not in dev's `tasks` table

## Root Cause: Multiple Bugs

### Bug 1 (PRIMARY): Task sync rejects empty-content tasks

**File:** `sd-watcher-callbacks.ts:421-428`

```typescript
const content = doc.getXmlFragment('content');
if (content.length === 0) {
  await crdtManager.unloadNote(itemId);
  throw new Error('Task is incomplete - content is empty');
}
```

Tasks can legitimately have empty content bodies (title is stored in metadata, not content). This check incorrectly treats valid empty-content tasks as "incomplete files still syncing" and retries forever. Since the content is genuinely empty, the task sync permanently fails.

### Bug 2: `discoverNewNotes` doesn't discover tasks

**File:** `note-discovery.ts:38`
Only scans `{SD}/notes/` directory. No `discoverNewTasks` equivalent exists. Tasks that fail activity sync are never discovered via filesystem scanning.

### Bug 3: `addToPollingGroup` hardcodes `itemType: 'note'`

**File:** `sd-watcher-manager.ts:538-540`

```typescript
this.pollingGroup.add({
  itemId: noteId,
  itemType: 'note',  // HARDCODED — should use actual type
  sdId,
  ...
});
```

The `addToPollingGroupWithType` variant exists (line 554) but isn't wired to the activity sync callbacks. When fast path hands off tasks, they're tracked as notes.

### Bug 4: `checkNoteExists` checks wrong path for tasks

**File:** `sd-watcher-callbacks.ts:654-658`

```typescript
checkNoteExists: (noteId: string) => {
  const noteDirPath = join(sdPath, 'notes', noteId); // Non-sharded, notes-only
  return Promise.resolve(existsSync(noteDirPath));
},
```

- Uses non-sharded flat path (should be `getShardedPath()`)
- Only checks `notes/` directory (tasks are in `tasks/`)
- Returns `false` for tasks → treated as "permanently deleted" → watermark advances past the entry

### Bug 5 (minor): SD init handler only scans `notes/` with UUID regex

**File:** `sd-init-handler.ts:154,169`
Only scans `notes/` directory and uses UUID regex that rejects base32-encoded IDs. Not relevant for sharded directories (which have single-char top-level entries).

### Unexplained: How was the notes record created?

Despite thorough investigation, I couldn't pinpoint the exact mechanism that created the `notes` row with "Untitled" title and empty content in the dev profile. The metadata (folder_id, created, modified) was correctly populated from the CRDT, suggesting the CRDT was successfully loaded at some point. Possible explanations:

- A race condition during initial sync
- A code path I haven't identified
- The task branch loaded the CRDT, metadata was read, but then a different code path created the notes record before cleanup

## Relevant Design Documents

- `ADR/storage/format-design.md` — Storage format and directory structure
- `ADR/storage/yjs-sync-architecture.md` — Sync architecture including activity logs
- `ADR/testing/sync-test-guardrails.md` — Testing checklist for sync-related changes

## Questions

1. **Bug 1 fix approach:** Should we simply remove the `content.length === 0` check from the task sync path? Tasks legitimately can have empty content (title-only tasks). The equivalent check for notes makes sense (notes without content ARE incomplete), but tasks should be importable with just metadata. **Do you agree?**

agree

2. **Bug 2 scope:** Should `discoverNewNotes` be extended to also scan `tasks/` directory (rename to `discoverNewItems`), or should we create a separate `discoverNewTasks` function? The former keeps discovery unified; the latter keeps responsibilities separate.

what are the tradeoffs outside of unified or not?

3. **Bug 3 fix:** The `addToPollingGroup` method should accept `itemType` parameter and pass it through. The activity sync callback `onHandoffToPollingGroup` already receives the `itemType` from `pollAndReload` — we just need to thread it through `addToPollingGroup`. **Straightforward fix — any concerns?**

nope

4. **Bug 4 fix:** `checkNoteExists` should use `getShardedPath()` and check both `notes/` and `tasks/` directories. OR it should receive `itemType` from the caller. The `pollAndReload` method already has `itemType`. **Which approach do you prefer?**

should receive itemType and probably be renamed checkItemExists

5. **Data repair:** For the existing dev profile, should we add a one-time migration/repair that finds notes records that should be tasks (by checking CRDT metadata for `isTask=true`) and creates the missing `tasks` records? Or should deleting the dev profile's database and letting it re-sync be sufficient?

I'll just recreate the profile, no need to one-off fix this

## Verification Strategy

| Strategy    | Tests                                          | Status   |
| ----------- | ---------------------------------------------- | -------- |
| Unit Tests  | Test task sync with empty content tasks        | 🟥 To Do |
| Unit Tests  | Test `discoverNewNotes` with tasks directory   | 🟥 To Do |
| Unit Tests  | Test `addToPollingGroup` type preservation     | 🟥 To Do |
| Unit Tests  | Test `checkNoteExists` with sharded task paths | 🟥 To Do |
| Integration | Multi-profile task sync test                   | 🟥 To Do |
