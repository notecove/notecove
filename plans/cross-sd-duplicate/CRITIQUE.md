# Plan Critique — Cross-SD Duplicate

## Ordering

**Issue: Steps 1 and 2 create intermediate broken state.** Step 1 removes the `moveToSD` IPC handler and types. Step 2 removes the renderer code that calls it. Between the two, TypeScript will fail on renderer code referencing removed types. These two steps should be merged or explicitly marked as one atomic commit unit.

**Recommendation:** Merge Steps 1 and 2 into a single step. The removal is conceptually one action: "remove all cross-SD move code." Splitting it creates unnecessary intermediate breakage.

## Feedback Loop

Good ordering otherwise:

- After merged Step 1+2: can verify app works, move restricted to same-SD
- After Step 3+4: can see tree view picker in "Move to..." dialog
- After Step 5+6: can test cross-SD duplicate end-to-end
- After Step 7: E2E coverage

## Missing Items

1. **ADR archival**: The `cross-sd-move-state-machine.md` ADR should be marked as superseded/archived. This isn't mentioned in the plan.

2. **Image `sdId` attribute rewriting**: When duplicating cross-SD, the CRDT content's `notecoveImage` nodes have `sdId` pointing to the source SD. The duplicate's image nodes need `sdId` updated to the target SD, otherwise images will be broken (the exact bug that prompted this change). The `rewriteMediaReferences` function currently only rewrites `imageId` (the media ref), not `sdId`. Step 5 needs to explicitly handle this.

3. **`storage_dirs.uuid` column**: This was added for `NoteMoveManager` (SD identification). Check if anything else uses it before deciding whether to remove or keep. If nothing else uses it, we should keep it — it's harmless and removing columns from SQLite is painful.

4. **`note_moves` table for existing users**: Existing users already have this table. The migration shouldn't be removed (that would break migration ordering). Instead, the table just becomes orphaned. Optionally add a migration to drop it, but that's low priority.

5. **`recordMoveActivity` in CRDTManager**: This method is called during cross-SD moves to write activity log entries. Verify if it's used for anything else. If not, it can be removed or left for now.

## Risk Assessment

- **Medium risk**: Removing ~3000 lines across 40+ files. Mitigation: TypeScript compiler will catch dangling references; targeted tests after removal.
- **Low risk**: `FolderPickerDialog` is new UI but follows existing patterns exactly.
- **Medium risk**: Cross-SD duplicate handler changes. Mitigation: TDD — write tests first, including the `sdId` attribute rewriting.

## Design Document Compliance

### `ADR/storage/format-design.md`

- Duplicate creates files using standard directory structure (sharded paths, attachment colocations). **Compliant.**
- Media references follow `notes_{noteId}_{attachmentId}` format. **Compliant.**

### `ADR/architecture/cross-sd-move-state-machine.md`

- Being removed entirely. **N/A — to be archived.**

### `ADR/integration/ipc-protocol.md`

- New handler signature follows existing patterns (optional params, Promise return). **Compliant.**
- Existing `note:duplicate` channel name preserved. **Compliant.**

## Summary of Required Plan Changes

1. Merge Steps 1+2 into single step
2. Add ADR archival task
3. Add explicit `sdId` attribute rewriting to Step 5
4. Keep `storage_dirs.uuid` column (don't remove)
5. Don't remove `note_moves` migration — let table be orphaned
6. Check `recordMoveActivity` usage
