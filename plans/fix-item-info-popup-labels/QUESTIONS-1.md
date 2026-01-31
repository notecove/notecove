# Questions for Item Info Popup Fix

## Analysis Summary

I've analyzed the Item Info Popup component and found the following:

### Issue 1: "Note Directory" Label

**Location:** `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx:412`

The label is hardcoded as "Note Directory" but should be "Item Directory" since this popup can display both notes and tasks.

**Backend behavior:** The backend IPC handler (`handleGetNoteInfo` in `note-query-handlers.ts:217-559`) already correctly handles both notes and tasks:

- It tries to load the item as a note first
- If not found, it tries to load as a task (line 254-274)
- It uses the correct base directory (`'notes'` or `'tasks'`) when constructing paths (line 251-273, 452)

So the backend is working correctly - the path shown is accurate for both notes and tasks. Only the label needs to change.

It is not. I have a task, and it has `notes` in the displayed notes directory, but checking the filesystem, it's in the `tasks` subtree of the sd, not `notes`

Also, for the task, it lists its total storage size as zero which also points to the path being wrong

### Issue 2: Sync Events Flickering

**Location:** `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx:113-121`

The component subscribes to live sync events via `window.electronAPI.note.onSyncEvent()`. The sync events are broadcast from the backend every time a CRDT update occurs (see `packages/desktop/src/main/index.ts:1060`).

**Possible causes of flickering:**

1. React re-renders causing visual flicker (even though the data isn't changing)
2. The component might be receiving duplicate events or events for other notes
3. The sync event callback in the backend might be firing unnecessarily

Looking at the subscription code:

```typescript
const unsubscribe = window.electronAPI.note.onSyncEvent((event) => {
  if (event.noteId === noteId) {
    setSyncEvents((prev) => [event, ...prev].slice(0, 100));
  }
});
```

This filters events by noteId, so duplicate events for other notes shouldn't cause re-renders. However, any event that matches this noteId will cause a state update and re-render.

## Relevant Design Documents

No specific ADRs are directly relevant to this UI fix. This is a straightforward label change and UI optimization.

## Questions

### Question 1: Sync Event Flickering Investigation

Can you describe the flickering behavior in more detail?

- Does it happen continuously or only when you're actively editing the note?
- Does the entire panel flash/redraw, or do you see individual event items appearing/disappearing?
- Are you seeing the same event appear multiple times, or is it a visual flicker without data changes?

This will help me determine if the issue is:

- **Option A**: Unnecessary re-renders (React optimization needed)
- **Option B**: Duplicate events being emitted from backend
- **Option C**: Events being received for the note even when nothing is happening (backend issue)

Happens continuously. And it was a task I had open at the time
Just the individual events in the list flickered
visual flicker without a data change

### Question 2: Sync Event Behavior When Idle

When you say "even when nothing is happening", are you:

- Not editing the note at all?
- The note is closed/not loaded?
- No sync activity with other devices?

This will help determine if we need to investigate why events are being emitted when the note is idle.

Nothing is touching the task I was looking at

### Question 3: Priority

Are both issues (label rename and flickering) equally important, or should I prioritize one over the other?

The label change is a quick fix (literally just changing one string). The flickering issue may require more investigation and testing depending on the root cause.

Well it shouldn't be just a label change for the reasons mentioned previously. And just do both.
