# Questions - Round 2

## Answers from Round 1

- **Intermixed sort**: Yes, sort by selected field (modified, created, title, manual)
- **Manual sort intermixed**: Yes, unified drag ordering across notes and tasks
- **Remove divider**: Yes
- **Visual distinction**: Keep distinct note/task appearances (no badge-only style)
- **Smart folder sort**: Smart folder's sort is the default, user can temporarily override
- **Search scope**: Filter within smart folder's results
- **Create buttons**: Per my recommendation, no create buttons in smart folders
- **Date filter**: Additive on top of smart folder criteria
- **Folder rename bug**: Confirmed — it's a real bug (stale `StorageDirectoryContext` cache)
- **Smart folder folder paths**: Yes, show which folder the item actually lives in
- **Unified rendering**: Yes, unify regular and smart folders to same rendering approach

## Folder Rename Bug - Root Cause Found

The `StorageDirectoryContext` loads folders on mount via `folder.listAll()` but **never re-fetches when folders are renamed**. There's a TODO in the code confirming this was a planned but incomplete feature. The fix is to add a folder update event listener that refreshes the context cache.

## Follow-up Questions

### Q5: Create buttons in smart folders

My recommendation is **no create buttons** since smart folders are virtual views spanning multiple real folders. The user can create items in real folders. Agreed?

agree

### Q6: Unified listPosition for manual sort

Currently notes have `note.listPosition` and tasks have `task.listPosition` — these are separate namespaces. To enable intermixed manual sorting, we need a unified position system. Two approaches:

1. **Use `listPosition` on both but in a shared namespace** — When reordering, compute fractional positions that interleave notes and tasks. This requires both to use the same fractional indexing space.
2. **Add a new `folderListPosition` field** on both notes and tasks that specifically represents position within the folder's unified list.

I lean toward option 1 since `listPosition` already exists on both types and the fractional indexing library should handle interleaving. Any preference?

option 2 sounds like a more consistent way of dealing with this and potentially future items

### Q7: Smart folder temporary sort state

When the user changes the sort in a smart folder view, should that preference persist (saved per smart folder) or reset when they navigate away and come back?

persist

### Q8: Scope confirmation

To confirm the full scope:

1. **Fix folder rename → chip update bug** (StorageDirectoryContext event listener)
2. **Intermix notes and tasks** in regular folder lists (unified sort, remove divider, keep distinct visuals)
3. **Add controls to smart folders** (All/Notes/Tasks, sort, date filter, search, Cmd+Shift+F)
4. **Unify rendering** so smart folders use DraggableNoteItem/DraggableTaskCard (not DraggableSmartFolderItem)
5. **Add folder path chips** to smart folder items
6. **Unified manual sort** across notes and tasks
7. **E2E tests** for all of the above (TDD — tests first)

Is this complete, or is there anything I'm missing or should deprioritize?

this all looks good
