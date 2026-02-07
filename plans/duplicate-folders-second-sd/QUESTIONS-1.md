# Questions - Duplicate Folders When Adding Second SD

## Analysis Summary

I've analyzed the codebase and found the root cause of the bug:

### Root Cause: Hardcoded Folder IDs in Demo Folder Creation

In `/packages/desktop/src/main/crdt/crdt-manager.ts` (lines 1505-1552), the `createDemoFolders` method creates demo folders with **hardcoded IDs**:

```typescript
private createDemoFolders(folderTree: FolderTreeDoc, sdId: string): void {
  const folders: FolderData[] = [
    {
      id: 'folder-1' as UUID,  // HARDCODED ID!
      name: 'Work',
      parentId: null,
      sdId,
      order: 0,
      deleted: false,
    },
    {
      id: 'folder-2' as UUID,  // HARDCODED ID!
      name: 'Projects',
      parentId: 'folder-1' as UUID,
      sdId,
      order: 0,
      deleted: false,
    },
    // ... more hardcoded IDs
  ];
```

When a second SD is created:

1. `loadFolderTreeUpdates()` is called
2. If the folder tree is empty, `createDemoFolders()` is called
3. This creates folders with the SAME IDs as the first SD (`folder-1`, `folder-2`, etc.)

Since each SD's FolderTreeDoc is independent, this creates folders with duplicate IDs across SDs. While the folders are stored correctly in separate CRDTs, the **UI may not properly distinguish them** when displaying the folder tree in multi-SD mode.

### The UI Issue

Looking at `FolderTree.tsx` (`buildMultiSDTreeNodes` function, lines 238-337):

- Each folder node uses the folder's `id` directly as the tree node ID
- In multi-SD mode, if two SDs have folders with the same ID (e.g., `folder-1`), the tree nodes will have duplicate IDs

This could cause:

1. React key conflicts (same key for different elements)
2. The tree library may not handle duplicate node IDs correctly
3. Folder operations may act on the wrong folder

## Relevant Design Documents

- `ADR/storage/format-design.md` - Storage format decisions
- No specific ADR for folder ID generation, but the codebase uses `generateBase32Id()` for unique IDs elsewhere

## Questions

### No Questions - Ready to Proceed

The fix is clear:

1. **Replace hardcoded folder IDs with dynamically generated UUIDs** in `createDemoFolders()`
2. **Write an e2e test** that:
   - Starts with a fresh default SD
   - Adds a second new SD
   - Verifies both SDs have their own distinct folders
   - Verifies there are no duplicate folder entries in the folder tree UI

The test should check that folder IDs are unique across both SDs.

## Website Documentation Check

This is a bug fix, not a new feature. No website documentation updates needed.
