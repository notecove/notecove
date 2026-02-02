# Questions - Phase 1

## Relevant Design Documents

- No ADRs appear directly relevant to this feature (it's UI-only state management)
- The feature affects only `NotesListPanel.tsx` and possibly `App.tsx`

## Analysis Summary

After reading the codebase, here's what I found:

### Bug 1: Folder click should clear search

**Already implemented!** There is an existing `useEffect` in `NotesListPanel.tsx` (lines 920-942) that clears search when `selectedFolderId` changes:

```typescript
const previousFolderIdRef = useRef<string | null | undefined>(undefined);
useEffect(() => {
  if (previousFolderIdRef.current === undefined) {
    previousFolderIdRef.current = selectedFolderId;
    return;
  }
  if (previousFolderIdRef.current !== selectedFolderId) {
    setSearchQuery('');
    void saveSearchQuery('');
    setIsSearching(false);
    // Cancel any pending search timeout
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
    previousFolderIdRef.current = selectedFolderId;
  }
}, [selectedFolderId, saveSearchQuery]);
```

This means clicking a folder in the folder tree **should already** clear the search. If it's not working, there may be a subtle bug (e.g., clicking the already-selected folder doesn't trigger the effect because `selectedFolderId` doesn't change).

### Bug 2: Cmd+Shift+F / "Find Note" should clear search

Currently, both `Cmd+Shift+F` (keyboard handler in App.tsx:808-816) and `Cmd+Alt+F` ("Find Note" menu item) just **focus** the search input. They do NOT clear the existing search text. This seems intentional for focus-to-search behavior.

### Bug 3: Note list ignores search when notes are created/modified

This is the main bug. In the event handlers (lines 661-875), when a `note:created` or `note:titleUpdated` etc. event fires, the handlers call `fetchNotes(selectedFolderId)` or do optimistic updates **without checking `isSearching`**. The `fetchNotes` function itself calls `setIsSearching(false)` on line 343, which actively cancels the search mode. So:

1. User searches for "foo"
2. A note is created or updated in the current folder
3. `onCreated` fires → calls `fetchNotes(selectedFolderId)`
4. `fetchNotes` sets `isSearching = false` and loads all folder contents
5. Search is gone, user sees all folder contents instead

## Questions

1. **Folder click clearing search**: When you say "clicking on a folder should clear the search," is the issue that it's NOT clearing the search currently? Or do you see it working but want to confirm it should? (There's already code for this - I want to know if you're observing a bug here or just stating the desired behavior for completeness.)

Interesting, this must have been broken before, but is working fine.

2. **"Find Note" / Cmd+Shift+F clearing search**: Currently these just focus the search input field. Do you want them to also **clear any existing search text** when activated? Or do you mean something else?

Yes, I want them to clear existing search text

3. **Note accelerator**: The menu says "Find Note" is `Cmd+Alt+F`, but the keyboard handler catches `Shift+Cmd+F`. Both just focus the search input. Should both clear search? Should the accelerator be changed to match?

It should be shift cmd f (and that's what I see in the edit menu itself, on Mac anyway)

4. **Search preservation scope**: For bug 3 (the main issue), the relevant events are:
   - `note:created` - currently calls `fetchNotes()` unconditionally
   - `note:deleted` - currently removes from list or refetches
   - `note:restored` - currently refetches
   - `note:titleUpdated` - currently does optimistic title update (this one is ok)
   - `note:modifiedUpdated` - currently does optimistic timestamp update (this one is ok)
   - `note:pinned` - currently does optimistic pin update (this one is ok)
   - `note:moved` - currently does optimistic move handling
   - `note:externalUpdate` - currently refetches unconditionally

   For the search-preserving behavior: when `isSearching` is true and an event fires, should I re-run the search query to get updated results? Or should I do a more targeted approach (e.g., for `note:created`, check if the new note matches the current search, and if so add it)?

Rerun the search

5. **Task events while searching**: The same issue likely applies to task events. Should tasks also be filtered by search when events arrive?

yes

## Website Documentation Check

This is a bug fix, not a new feature. No website documentation updates needed.
