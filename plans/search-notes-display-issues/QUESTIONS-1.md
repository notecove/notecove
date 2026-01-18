# Questions for Search Notes Display Issues

## Analysis Summary

I've identified three issues:

### Issue 1: Missing Folder Path in Search Results

**Root Cause**: In `NotesListPanel.tsx` (lines 287-298), when processing search results, `folderId` is hardcoded to `null` because the search API doesn't return folder information. The `DraggableNoteItem` component only shows the folder path when `folderId` is truthy.

**Solution**: Extend the search query in `note-repository.ts` to join with the notes table and include `folder_id` in the search results. Then update `UnifiedSearchResult` type and the `performSearch` function to use this data.

### Issue 2: Timestamps Show as Unix Epoch (December 31, 1969)

**Root Cause**: In `NotesListPanel.tsx` (lines 292-293), `created` and `modified` are hardcoded to `0` because the search API doesn't return timestamps. When `formatDate(0)` is called, it displays Unix epoch (Jan 1, 1970 UTC / Dec 31, 1969 in US timezones).

**Solution**: Extend the search query to include `created` and `modified` timestamps from the notes table, update the type, and pass them through.

### Issue 3: Shift+Cmd+F Should Focus Notes Search Box

**Current Behavior**:

- `Opt+Cmd+F` (menu "Find Note") → focuses notes search box ✓
- `Cmd+F` (menu "Find in Note") → opens search panel in editor ✓
- `Shift+Cmd+F` (no menu item) → toggles search panel in editor (via keyboard listener in App.tsx lines 763-770)

**Requested Behavior**: `Shift+Cmd+F` should focus the notes search box (same as `Opt+Cmd+F`).

---

## Questions

### 1. Keyboard Shortcut Clarification

You want `Shift+Cmd+F` to go to the notes search box. Should I:

**Option A**: Make both `Opt+Cmd+F` AND `Shift+Cmd+F` trigger "Find Note" (notes search box)

- Keep the existing `Opt+Cmd+F` menu accelerator
- Add `Shift+Cmd+F` as an additional way to trigger the same action

**Option B**: Change the menu accelerator from `Opt+Cmd+F` to `Shift+Cmd+F`

- Remove `Opt+Cmd+F` binding entirely
- `Shift+Cmd+F` becomes the only way to access Find Note (besides clicking)

I'm assuming **Option A** is what you want - where both shortcuts work. Please confirm.

A

### 2. Search Results - SD (Storage Directory) Context

The search is performed across all notes, but do search results need the `sdId` (storage directory ID) to be accurate? Currently it just uses `activeSdId`. Should the search query also return the actual `sdId` of each note so we can display which SD a note belongs to (in case the user has multiple SDs)?

**Current behavior**: All search results get `sdId: activeSdId ?? ''`
**Possible improvement**: Return actual `sdId` from the search query

This is likely out of scope, but I want to confirm you only want folder path and timestamps fixed.

yes

### 3. Website Documentation

This is a bug fix for the desktop app. I don't believe this warrants a website feature documentation update since it's not adding new functionality, just fixing display issues. Do you agree?

agree

Related to question 2 - I would like the folder information in the note items in the notes list to have the SD as well (at the beginning)

Only somewhat related, and an expansion of scope, above the note editor toolbar, I'd like to have the path to the note (including sd) shown. Sometimes when navigating but not opening a note, I've forgotten where the note I have open lives.
