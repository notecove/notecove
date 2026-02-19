# Questions - Round 2

## Bug 2 (continued): Double-click opens wrong note — Root cause found

### The Race Condition

In `App.tsx`, there are two effects that set `selectedNoteId` on mount:

1. **URL parameter parsing** (line 227-289): Synchronously reads `noteId` from URL params and calls `setSelectedNoteId(correctNoteId)`. This is how the minimal window knows which note to show.

2. **"Auto-select saved note on first load"** (line 807-837): Asynchronously reads `selectedNoteId` from app state database (`appState.get('selectedNoteId')`) and calls `setSelectedNoteId(savedNoteId)`. This restores the last-viewed note from the previous session.

Effect 2 only skips for project windows (`IS_PROJECT_WINDOW || projectWindowMode`), but **does not skip for minimal windows**. Since it's async, it fires after the URL param parsing, overwriting the correct noteId with the saved one.

**This is why:**

- The correct note briefly appears (from URL param parsing)
- Then the wrong note loads (from saved state restoration)
- The wrong note is always the same (the last-viewed note when the app started)

### Proposed Fix

Add `minimalMode` to the guard in the saved note effect:

```typescript
// Line 807-808
useEffect(() => {
  if (IS_PROJECT_WINDOW || projectWindowMode || minimalMode) return;
  // ... rest of effect
```

This makes sense because minimal windows are always created with an explicit noteId — they should never fall back to the saved note.

### No questions — just confirming approach

This is straightforward. The fix is a one-line guard addition. No ambiguity here.

## Bug 2 (continued): Single-click navigation in tasks

You said you'd like single-click on a note link in a task to **open the note in the same pane as the task detail**. Here's how I plan to implement this:

### Main window behavior

In `App.tsx`, when `TaskDetailPanel` is shown (because `selectedTaskId` is set), clicking a note link should:

1. Call `handleNavigateToNote(noteId, headingId)`
2. This calls `setSelectedNoteId(noteId)` and `setSelectedTaskId(null)`
3. The right panel switches from TaskDetailPanel to EditorPanel showing the note

This works by simply passing `onNavigateToNote={handleNavigateToNote}` through `TaskDetailPanel` to its `TipTapEditor`.

### Project window behavior

The project window doesn't have a note editor. For the project window, single-click on a note link should open the note in a **new minimal window** (same as double-click behavior). This is the most natural behavior since the project window is task-focused.

### Implementation

1. Add `onNavigateToNote` prop to `TaskDetailPanel` interface
2. Pass it through to `TipTapEditor`
3. In `App.tsx`, pass `handleNavigateToNote` to `TaskDetailPanel`
4. In `ProjectWindow.tsx`, pass a callback that opens a new minimal window

### Question

Does the project window behavior (opening a new window for note links) sound right to you? The alternative would be to somehow switch the project window to show a note, but that doesn't fit the project window's design.
