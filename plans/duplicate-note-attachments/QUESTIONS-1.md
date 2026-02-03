# Questions - Duplicate Note Attachments

## Current Behavior

The `handleDuplicateNote` function in `packages/desktop/src/main/ipc/handlers/note-edit-handlers.ts:53-161`:

1. Generates a new base32 ID for the duplicate
2. Copies the CRDT document state (which preserves all content including image node references)
3. Prefixes title with "Copy of"
4. Creates a new database entry
5. Does **not** initialize the note's filesystem directories (no `initializeNote()` call)
6. Does **not** copy the `attachments/` directory from the source note
7. Does **not** copy the `snapshots/` directory from the source note
8. Does **not** rewrite media references in the duplicated document

This means the duplicated note's content still has `notecoveImage` nodes with `imageId` attributes like `notes_{originalNoteId}_{attachmentId}`, pointing at the **original** note's attachments. While they technically render (the `parseMediaRef` resolves to the original note's files), this is fragile -- if the original is deleted, the duplicate loses its images.

## What Needs to Happen

1. **Initialize the new note's directories** on disk via `SyncDirectoryStructure.initializeNote(newNoteId)` (the regular `handleCreateNote` does this but duplicate skips it)
2. **Copy attachments** from source note to new note (both the media files and `.meta.json` metadata)
3. **Copy legacy hash-based images** if any are referenced (from `{SD}/media/`)
4. **Rewrite media references** in the CRDT document: change `notes_{sourceNoteId}_{attachmentId}` to `notes_{newNoteId}_{attachmentId}` in all `notecoveImage` nodes
5. **Snapshots**: These are CRDT snapshots of the document state, not user-facing content. For a fresh duplicate, the new note will create its own snapshots going forward.

## Questions

### 1. Snapshots: Should they be copied?

Snapshots contain compressed CRDT document state at various points in time. They serve as recovery/fast-load points. For a duplicate:

- The duplicate already gets the full CRDT state via `Y.encodeStateAsUpdate`
- New snapshots will be created as the duplicate is edited
- Copying old snapshots would give the duplicate a history of the _original_ note, which seems semantically wrong

**My recommendation**: Don't copy snapshots for duplicates. The duplicate starts with the current state and builds its own history. This differs from "move to SD" which IS the same note and wants its history.

Do you agree, or should snapshots be copied?

That makes sense. But still create the `snapshots` directory

### 2. Legacy hash-based images (`{SD}/media/{hash}.{ext}`)

These are content-addressed by hash. If the source note references legacy hash-based images, those don't need to be _copied_ (they're shared by hash) and the references don't contain a noteId, so they don't need rewriting.

Do you want me to handle these anyway (e.g., some kind of validation), or is it fine to only handle the `notes_{noteId}_{attachmentId}` format references?

Don't handle the old legacy stuff at all. just the `notes_{noteId}_{attachmentId}` format references

### 3. Website documentation

This is a bug fix to existing functionality (duplicate note), not a new feature. I don't think website docs need updating. Agree?

agree

## Relevant Design Documents

- `ADR/storage/format-design.md` - Note directory structure, attachment storage layout, snapshot format
- `packages/shared/src/storage/media-storage.ts` - MediaStorage API for reading/writing attachments
- `packages/shared/src/storage/sd-structure.ts` - SyncDirectoryStructure for directory initialization
- `packages/desktop/src/main/ipc/handlers/media-handlers.ts` - `parseMediaRef()` and `createMediaRef()` functions
- `packages/desktop/src/main/image-cleanup-manager.ts` - `extractImageReferencesFromXmlFragment()` for finding image refs in CRDT content
