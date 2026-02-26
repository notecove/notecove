# Phase 2: Folder Sync Tests

**Status:** 🟩 Done

**Files:**

- Extend: `packages/desktop/e2e/folder-sync.spec.ts`
- Extend: `packages/desktop/e2e/ios-desktop-folder-sync.spec.ts`

## Existing Coverage (DO NOT DUPLICATE)

`folder-sync.spec.ts` already tests:

- ✅ Create folder on A → appears on B with correct name
- ✅ Rename folder on A → name updates on B
- ✅ Move folder under parent on A → hierarchy updates on B
- ✅ Delete folder on A → disappears from B
- ✅ Nested folder structure syncs correctly
- ✅ Activity log entries created for folder operations
- ✅ Concurrent folder operations from both instances converge
- ✅ CRDT files stored in shared SD

`ios-desktop-folder-sync.spec.ts` already tests:

- ✅ iOS creates folder → desktop shows
- ✅ iOS renames folder → desktop updates
- ✅ iOS deletes folder → desktop removes
- ✅ Desktop creates folder → CRDT files exist
- ✅ Desktop renames folder → CRDT updated
- ✅ Round-trip: desktop creates, iOS reads, iOS renames, desktop sees rename

## NEW Tests to Add

### 2.1 Restart Persistence (add to `folder-sync.spec.ts`)

```
describe('folder restart persistence')
  - create folder → restart app → folder still in sidebar
  - create nested folders (A > B > C) → restart → hierarchy intact in sidebar
  - create folder, add notes to it → restart → notes still in folder
  - create folder, rename it → restart → new name visible
  - create folder, delete it → restart → folder gone from sidebar
```

### 2.2 Cross-Instance Order Field (add to existing cross-instance describe)

```
  - order: reorder folders on A → order reflected on B in sidebar
```

### 2.3 Cross-Instance Restart (add to `folder-sync.spec.ts`)

```
describe('folder cross-instance restart')
  - create folders on A → restart B → folders visible on B sidebar
  - create nested hierarchy on A → restart B → hierarchy intact on B
  - rename folder on A → restart B → new name on B
  - delete folder on A → restart B → folder gone from B
```

### 2.4 iOS↔Desktop Missing Tests (add to `ios-desktop-folder-sync.spec.ts`)

```
  - iOS moves folder (reparent) → desktop sidebar hierarchy updates
  - desktop deletes folder → CRDT contains deleted=true
```

### 2.5 UI Live Update Verification (add to `folder-sync.spec.ts`)

```
describe('folder UI live updates')
  - creating folder on A → B sidebar updates WITHOUT page reload
  - renaming folder on A → B sidebar label changes WITHOUT reload
  - deleting folder on A → B sidebar removes it WITHOUT reload
  - moving notes to folder on A → B note list updates when folder selected
```

Note: Some existing cross-instance tests already implicitly verify UI updates. The new tests should use explicit timing assertions (e.g., no `page.reload()` between action and verification) to confirm live updates.
