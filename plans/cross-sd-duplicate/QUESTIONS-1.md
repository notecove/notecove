# Questions — Cross-SD Duplicate

## Relevant Design Documents

- `ADR/architecture/cross-sd-move-state-machine.md` — The cross-SD move state machine (to be removed/archived)
- `ADR/storage/format-design.md` — Storage format tenets (attachments, sharding, CRDT logs)
- `ADR/integration/ipc-protocol.md` — IPC protocol patterns

## Scope & Behavior Questions

### Q1: What happens to the existing "Move to..." context menu item?

Currently the "Move to..." context menu opens a folder picker that shows folders from ALL SDs. If the user picks a folder in a different SD, it triggers the cross-SD move. Options:

- **A) Keep "Move to..." but restrict to same-SD folders only** — The picker only shows folders from the note's current SD. Moving between folders within the same SD still works.
- **B) Remove "Move to..." entirely** — Only folder drag-drop within the same SD works for reorganizing.
- **C) Keep "Move to..." showing all SDs, but same-SD is a move, cross-SD is a duplicate** — The dialog changes behavior depending on whether source and target are the same SD.

My recommendation: **Option A** — simplest, clearest semantics. The dialog title stays "Move Note to Folder" and only shows the current SD's folders.

Agree

### Q2: What about drag-and-drop across SDs in the folder tree?

Currently users can drag notes from one SD's folder to another SD's folder in FolderTree. This triggers a cross-SD move with a confirmation dialog (`CrossSDConfirmDialog`). Options:

- **A) Disable cross-SD drag-drop entirely** — Dragging to a different SD's folder does nothing (or shows an error).
- **B) Convert cross-SD drag-drop to duplicate** — Dragging to a different SD creates a duplicate there.
- **C) Remove drag-drop support for cross-SD, keep same-SD drag-drop** — Same behavior as disabling but more explicit.

C

### Q3: Duplicate dialog behavior

When the user clicks "Duplicate" in the context menu, the new flow would show a folder picker. Questions:

- **A) Should it show ALL SDs' folders?** (Yes — this is the whole point, enabling cross-SD duplication)
  Yes

- **B) Should the current folder be pre-selected?** (Seems sensible)
  Yes

- **C) Should there be a "Duplicate in place" option** (i.e., same folder, no dialog) in addition to "Duplicate to..."? Or should every duplicate go through the picker?
  yes

- **D) Dialog title**: "Duplicate Note to Folder"?
  agree

### Q4: What happens to the `NoteMoveManager` and `note_moves` table?

The `NoteMoveManager` class (~1000 lines) and the `note_moves` database table implement the cross-SD move state machine with crash recovery. Since we're removing cross-SD moves:

- **A) Delete `NoteMoveManager` entirely** — Remove the class, the `note_moves` table creation, recovery logic in main/index.ts.
- **B) Keep for potential future use** — Just stop calling it.

My recommendation: **Option A** — dead code is maintenance burden.

Agree A

### Q5: What about the E2E tests for cross-SD moves?

There are 7+ E2E test files for cross-SD moves. Options:

- **A) Delete all cross-SD move E2E tests** — They test removed functionality.
- **B) Convert some to test cross-SD duplicate** — Reuse the multi-instance infrastructure.

My recommendation: We should delete the old ones and write new E2E test(s) for cross-SD duplicate.

Agree with recommendation

### Q6: Should the duplicate copy images/attachments?

The current `note:duplicate` handler already copies all attachments to the new note (with rewritten media references). For cross-SD duplicate, the attachments need to be copied to the target SD's note directory. The existing media copy logic should work — it's the same concept, just targeting a different SD.

Confirming: the duplicate should include all images/attachments, with media references rewritten for the new note ID?

yes

### Q7: Title behavior for cross-SD duplicate

Current duplicate prepends "Copy of " to the title. Should cross-SD duplicates follow the same convention?

yes

### Q8: Website documentation

The website doesn't currently document cross-SD moves. Since we're replacing moves with duplicates:

- The "Move to..." feature page (`website/features/folders-organization.md`) doesn't mention cross-SD moves
- Should we add documentation for the new cross-SD duplicate capability? It might not warrant its own feature page.

add doc for duplicate -- yeah, put it on some existing page where it would make sense

### Q9: Multi-select duplicate

Currently "Duplicate" in the context menu is hidden when multiple notes are selected. Should the new "Duplicate to..." with folder picker support multi-select?

No

### Q10: What about the cross-sd-move-fix branch work?

There's significant work on the `cross-sd-move-fix` branch (Phases A-C complete: deletion log writing, SD-scoped deletion sync, iOS DeletionSync, E2E tests). Since we're removing cross-SD moves:

- The DeletionSync work (Phases A-B) for iOS is still valuable for other deletion scenarios
- The E2E test infrastructure may be reusable
- Should we cherry-pick the iOS DeletionSync work, or is that a separate concern?

we should preserve what makes sense to

Not mentioned, but the current folder picker pop up is pretty ugly with just a bunch of radio buttons. Some kind of tree view thing instead would be good (both for move and duplicate)
