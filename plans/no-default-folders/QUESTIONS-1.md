# Analysis Questions - No Default Folders

## Summary of Findings

### Desktop Implementation

The default folders (Work, Personal, Recipes, etc.) are created in:

**File**: `packages/desktop/src/main/crdt/crdt-manager.ts`

**Location 1** - `loadFolderTreeUpdates()` (lines 1184-1188):

```typescript
// Check if folder tree is empty (new installation) - create demo folders for any SD
const folders = folderTree.getAllFolders();
if (folders.length === 0) {
  this.createDemoFolders(folderTree, sdId);
}
```

**Location 2** - Error fallback (lines 1191-1192):

```typescript
// On error, create demo folders for this SD
this.createDemoFolders(folderTree, sdId);
```

**The `createDemoFolders()` function** (lines 1505-1559) creates:

- Work (root)
  - Projects (child)
- Personal (root)
  - Ideas (child)
  - Recipes (child)

### iOS Implementation

**iOS does NOT auto-create demo folders.** The iOS `CRDTManager.swift` simply loads folder tree state from disk and does not have any demo folder creation logic. The "Work/Personal" folders seen in iOS code are only:

1. `SampleData.swift` - mock data for testing
2. `DebugUtilitiesView.swift` - sample data for debug UI display
3. Test files - test fixtures

### Relevant Design Documents

- `ADR/storage/format-design.md` - Storage format design (folder trees stored as CRDT)
- `ADR/storage/yjs-sync-architecture.md` - How CRDT updates sync across instances

No architectural constraints apply to this change - we're simply removing a convenience feature.

### Existing Test

There's one test that explicitly validates demo folder creation:

**File**: `packages/desktop/src/main/crdt/__tests__/crdt-manager.test.ts` (lines 929-936)

```typescript
it('should create demo folders for any SD when empty', async () => {
  // The loadFolderTree creates demo folders for any SD when empty
  const folderTree = await manager.loadFolderTree('test-sd-id');
  const folders = folderTree.getAllFolders();

  // Demo folders should be created
  expect(folders.length).toBeGreaterThan(0);
});
```

## Verification Strategy

| Strategy            | Applicable? | Rationale                                   |
| ------------------- | ----------- | ------------------------------------------- |
| Unit Tests          | Yes         | Update/remove the existing demo folder test |
| E2E Tests           | Possibly    | May need to check folder-dependent tests    |
| Manual Verification | Minimal     | Quick check that new SD has no folders      |

This is a simple removal of functionality - the verification is straightforward:

1. Ensure the demo folder creation code is removed
2. Ensure tests are updated to reflect the new behavior
3. Verify no other tests rely on demo folders existing

## Questions

None. The scope is clear:

1. Remove `createDemoFolders()` function from desktop
2. Remove the two calls to it in `loadFolderTreeUpdates()`
3. Update the test that expects demo folders
4. iOS already doesn't create default folders - no changes needed

## Website Documentation Check

This feature **removes** existing behavior. No website documentation updates are needed - we're removing the "demo folders" convenience feature, not adding a feature that needs documentation.
