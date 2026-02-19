# Questions - Round 1

## Bug 1: Notes with `→` character can't link to headings

### Root Cause Analysis

The `HEADING_MODE_MARKER` is `→` (the same character). When a user selects a note with `→` in the title (e.g., "Deployment → Steps"), the autocomplete inserts:

```
[[Deployment → Steps →
```

Then `parseAutocompleteQuery` uses `query.indexOf(HEADING_MODE_MARKER)` which finds the **first** `→` in the title, not the intentional marker. This gives a wrong `headingQuery` (includes part of the title + another `→`) and heading filtering fails.

**The fix**: Change `indexOf(HEADING_MODE_MARKER)` to `lastIndexOf(HEADING_MODE_MARKER)` in `parseAutocompleteQuery` across three files:

1. `packages/shared/src/editor/extensions/inter-note-link.ts` (line 203)
2. `packages/desktop/src/renderer/src/components/EditorPanel/extensions/InterNoteLink.ts` (line 145)
3. `packages/shared/src/ios-editor/extensions/link-autocomplete.ts` (line 162)

### Questions

1. **Is this the correct fix?** The `lastIndexOf` approach assumes the marker will always be the last `→` in the query. This is true because the marker is appended after the note title. The only edge case would be if a user typed `→` after the marker, but that would be after the heading search text and shouldn't happen in practice. Do you agree with `lastIndexOf`?

It was what i was thinking as I was reading your assessment. So yes.

2. **Should we trim the headingQuery?** Currently after split, the heading query includes a leading space (from `${item.title} ${HEADING_MODE_MARKER}`). The space is trimmed during `includes()` comparison since both sides are lowercased but the query `" intro"` vs `"intro"` - actually this works because `includes(" intro")` would not match `"Introduction"`. Wait, let me re-check... The heading query after `lastIndexOf` + 1 would be `"intro"` (the part after the last `→`). The space is between the title and the marker: `"Deployment → Steps →intro"`. `lastIndexOf("→")` finds position of the last `→`, then `substring(lastIndex + 1)` gives `"intro"`. That's correct - no trimming needed.

## Bug 2: Note links in task descriptions don't work

### Root Cause Analysis

`TaskDetailPanel` renders a `TipTapEditor` with `noteId={task.id}` and `onTaskClick={onTaskClick}`, but **never passes `onNavigateToNote`**. This affects:

1. **Single click**: `InterNoteLink.handleClick` → calls `onLinkClick(noteId)` → TipTapEditor's callback checks `if (onNavigateToNote)` → it's `undefined` → **nothing happens**

2. **Double click**: `InterNoteLink.handleDoubleClick` → calls `onLinkDoubleClick(noteId)` → TipTapEditor creates a new window with `window.electronAPI.testing.createWindow({noteId: linkNoteId, minimal: true})`. This should actually work for opening notes in new windows.

This bug exists in both:

- Main window (`App.tsx` line 1656): `<TaskDetailPanel>` without `onNavigateToNote`
- Project window (`ProjectWindow.tsx`): Same issue

### Questions

1. **For single-click on a note link in a task, what should happen?**
   - In the **main window**: Should it navigate to the note in the same window (replacing the task detail view with the note editor)? This is what `handleNavigateToNote` does - it calls `setSelectedNoteId(noteId)` and `setSelectedTaskId(null)`.
   - In the **project window**: There's no note editor panel. Should it open the note in a new window? Or navigate to the main window?

Could it open the note in the same pane as the taskdetail? I think that'd be ideal.

2. **For double-click, is it currently broken or working?** The double-click handler calls `window.electronAPI.testing.createWindow({noteId: linkNoteId})`. This _should_ open a new window with that note. You mentioned double-clicking brings up a note editor with the wrong note. Let me verify - the `onLinkDoubleClick` callback in TipTapEditor (line 328-342) uses `linkNoteId` from the callback parameter, not `noteIdRef.current`. So the noteId should be correct. Could you describe the exact wrong behavior more? Specifically: which note shows up instead of the one you clicked?

It seems always to be the same note, but I wouldn't see why it was special. It _may_ be the note that the main window opened on application start.

3. **The breadcrumbs briefly showing the right note**: Could you clarify what you mean by "breadcrumbs"? Is this the title bar of the new window, or some path indicator within the editor? This would help me pinpoint the exact loading/display issue.

In the editor pane, there's a place where it has the folder path to the note in the editor. And that's where I'm momentarily seeing the correct note data. So I'm thinking that maybe it's trying to restore the note that was last in an editor when notecove shut down most recently.

## Relevant Design Documents

- `ADR/testing/unit-tests.md` - For the `parseAutocompleteQuery` fix (unit testable)
- `ADR/testing/e2e-playwright.md` - For testing note link clicks in task detail panels

## Verification Strategy

### Bug 1 (→ in heading linking)

- **Unit tests**: Add tests to `InterNoteLink.test.ts` for `parseAutocompleteQuery` with `→` in note titles (requires mocking `pendingNoteSelection`)
- Same test for the shared version in `packages/shared/src/__tests__/`
- **Manual verification**: Create a note with `→` in its title that has headings, try linking to a heading from another note

### Bug 2 (Note links in tasks)

- **Unit tests**: Verify that `TaskDetailPanel` passes `onNavigateToNote` to `TipTapEditor`
- **E2E tests**: Click a note link in a task description, verify navigation occurs
- **Manual verification**: May be needed to verify the exact behavior in project windows

## Website Documentation

This is a bug fix, not a new feature. No website documentation changes needed.
