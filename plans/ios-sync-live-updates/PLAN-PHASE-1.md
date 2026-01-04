# Phase 1: Switch to Collaboration Extension

**Phase Progress:** `0%`

**Parent Plan:** [PLAN.md](./PLAN.md)

## Overview

Switch ios-editor.ts from manual "delete all + insert all" Yjs synchronization to using TipTap's Collaboration extension. This is the critical fix for the content duplication bug.

---

## Background: The Duplication Bug

### Current Problematic Code

In `ios-editor.ts`, both `performAutoSave()` and `syncAndGetUpdate()` use this pattern:

```typescript
// PROBLEMATIC: Delete all content, then insert current editor state
ydoc.transact(() => {
  content.delete(0, content.length);
  const json = editor!.getJSON();
  prosemirrorJSONToYXmlFragment(editor!.schema, json, content);
});
```

### Why This Causes Duplication

1. **Instance A** edits note, calls `syncAndGetUpdate()`
   - Deletes all content in Y.Doc
   - Inserts current editor state
   - Saves delta as `.crdtlog` file

2. **Instance B** (concurrent) also edits note, calls `syncAndGetUpdate()`
   - Deletes all content in Y.Doc (different Y.Doc instance)
   - Inserts its current editor state
   - Saves delta as `.crdtlog` file

3. **When both deltas merge:**
   - Yjs sees: "A deleted content", "B deleted content", "A inserted content", "B inserted content"
   - Delete operations are position-based, insert operations create new content
   - Result: Both insertions survive = **doubled content**

### The Fix: Collaboration Extension

The Collaboration extension binds the TipTap editor directly to the Y.Doc. Changes flow automatically:

- User types → ProseMirror transaction → Y.Doc update (via y-prosemirror)
- Remote update → Y.Doc change → ProseMirror transaction (via y-prosemirror)

No manual `delete + insert` needed. Concurrent edits merge at the character level.

---

## 1.0: Verify Collaboration extension dependency

**Status:** 🟥 To Do

Confirm `@tiptap/extension-collaboration` version 3.14.0 is already in `packages/shared/package.json`.

(Already verified during planning - it's there at line 60)

---

## 1.1: Add Collaboration extension to ios-editor.ts

**Status:** 🟥 To Do

### Implementation Details

```typescript
// Add import
import { Collaboration } from '@tiptap/extension-collaboration';

// Create Y.Doc at module level (before editor)
let ydoc: Y.Doc = new Y.Doc();

// In NoteCoveEditor.init()
editor = new Editor({
  element: container,
  extensions: [
    StarterKit.configure({
      history: false, // IMPORTANT: Disable built-in history, use yUndoManager
      heading: { levels: [1, 2, 3] },
      bulletList: false,
    }),
    NotecoveBulletList,
    Underline,
    TriStateTaskItem,
    // ... other extensions ...

    // NEW: Add Collaboration extension
    Collaboration.configure({
      document: ydoc,
      field: 'content', // Use 'content' fragment for ProseMirror content
    }),
  ],
  // ... rest of config
});
```

### Key Changes

1. **Disable StarterKit history**: Collaboration uses `yUndoManager` instead
2. **Create Y.Doc earlier**: Must exist before Editor initialization
3. **Remove manual sync**: No more `prosemirrorJSONToYXmlFragment` calls in save

### Test Cases

- [ ] Editor initializes with Collaboration extension
- [ ] Typing updates Y.Doc automatically
- [ ] Y.Doc changes update editor automatically
- [ ] Undo/redo works

---

## 1.2: Refactor loading to work with Collaboration

**Status:** 🟥 To Do

### Current Loading Flow (Manual sync)

```typescript
loadFromYjs(noteId: string, stateBase64: string) {
  ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, bytes);
  const content = ydoc.getXmlFragment('content');
  const node = yXmlFragmentToProseMirrorRootNode(content, editor.schema);
  editor.commands.setContent(node.toJSON()); // Manual sync!
}
```

### New Loading Flow (Automatic sync)

```typescript
loadFromYjs(noteId: string, stateBase64: string) {
  if (!editor || !ydoc) {
    postToSwift('error', { message: 'Editor not initialized' });
    return false;
  }

  currentNoteId = noteId;
  isLoadingNote = true;

  // Decode base64
  const bytes = base64ToUint8Array(stateBase64);

  // Apply to Y.Doc - Collaboration extension automatically syncs to editor
  Y.applyUpdate(ydoc, bytes, 'load');

  // Capture state vector for delta encoding
  originalStateVector = Y.encodeStateVector(ydoc);

  isLoadingNote = false;
  postToSwift('loaded', { noteId });
  return true;
}
```

### What to Remove

- Remove import of `yXmlFragmentToProseMirrorRootNode`
- Remove `editor.commands.setContent()` call
- Remove manual content conversion

### Test Cases

- [ ] Editor renders content from Y.Doc after load
- [ ] No manual setContent calls needed
- [ ] State vector captured correctly
- [ ] Empty note (new note) works correctly

---

## 1.3: Refactor saving to remove destructive pattern

**Status:** 🟥 To Do

### Current Saving (PROBLEMATIC)

```typescript
function performAutoSave() {
  // PROBLEMATIC: Delete all + insert all
  ydoc.transact(() => {
    content.delete(0, content.length);
    const json = editor!.getJSON();
    prosemirrorJSONToYXmlFragment(editor!.schema, json, content);
  });

  const update = Y.encodeStateAsUpdate(ydoc, originalStateVector);
  // ... send to Swift
}
```

### New Saving (CORRECT)

```typescript
function performAutoSave() {
  if (!editor || !ydoc || !currentNoteId) return;

  // Y.Doc is already up-to-date thanks to Collaboration extension
  // Just encode the delta since last save
  const update = Y.encodeStateAsUpdate(ydoc, originalStateVector);

  // Check if there are actual changes
  if (update.length <= 2) {
    // Empty update (just header bytes)
    return;
  }

  const updateBase64 = uint8ArrayToBase64(update);

  // Update state vector for next save
  originalStateVector = Y.encodeStateVector(ydoc);

  postToSwift('autoSave', { noteId: currentNoteId, updateBase64 });
}
```

### syncAndGetUpdate Changes

```typescript
syncAndGetUpdate(): string | null {
  cancelAutoSave();

  if (!editor || !ydoc) return null;

  // NO MORE DELETE + INSERT!
  // Just encode current state as delta
  const update = Y.encodeStateAsUpdate(ydoc, originalStateVector);
  const updateBase64 = uint8ArrayToBase64(update);

  // Update state vector
  originalStateVector = Y.encodeStateVector(ydoc);

  postToSwift('synced', { noteId: currentNoteId });
  return updateBase64;
}
```

### What to Remove

- Remove `content.delete(0, content.length)`
- Remove `prosemirrorJSONToYXmlFragment()` calls
- Remove import of `prosemirrorJSONToYXmlFragment`

### Test Cases

- [ ] Auto-save sends delta (not full state)
- [ ] syncAndGetUpdate sends delta
- [ ] No delete+insert operations in save path
- [ ] Empty changes don't trigger saves

---

## 1.4: Add applyRemoteUpdate function

**Status:** 🟥 To Do

### Implementation

```typescript
/**
 * Apply a remote Yjs update to the current document.
 * Called by Swift when ActivitySync detects changes from another instance.
 */
applyRemoteUpdate(noteId: string, updateBase64: string): boolean {
  if (!editor || !ydoc || currentNoteId !== noteId) {
    console.log('[ios-editor] applyRemoteUpdate: note mismatch or not initialized');
    return false;
  }

  try {
    const bytes = base64ToUint8Array(updateBase64);

    // Apply update with 'remote' origin
    Y.applyUpdate(ydoc, bytes, 'remote');

    // Update state vector for future delta encoding
    originalStateVector = Y.encodeStateVector(ydoc);

    console.log(`[ios-editor] Applied remote update: ${bytes.length} bytes`);
    postToSwift('remoteUpdateApplied', { noteId });
    return true;
  } catch (error) {
    console.error('[ios-editor] Failed to apply remote update:', error);
    return false;
  }
}
```

### Test Cases

- [ ] Apply update for current note succeeds
- [ ] Reject update for different note
- [ ] Reject update when no note is loaded
- [ ] State vector is updated after apply
- [ ] Invalid base64 is handled gracefully

---

## 1.5: Rebuild ios-editor bundle and test

**Status:** 🟥 To Do

### Build Steps

```bash
cd packages/shared
pnpm build:ios-editor
```

### Copy to iOS

The build script should copy to iOS automatically, but verify:

```bash
ls -la ../ios/NoteCove/Resources/ios-editor-bundle.js
```

### Manual Testing

1. Build iOS app in Xcode
2. Launch app
3. Open an existing note with content
4. Verify content loads correctly
5. Type some text, tap Done
6. Close note, reopen - verify content persists
7. Edit again, save again - verify no duplication
8. Check Xcode console for any JS errors

### Test Cases

- [ ] Bundle builds without errors
- [ ] iOS app builds with new bundle
- [ ] Editor loads and renders existing content
- [ ] Typing works and triggers auto-save
- [ ] Save/reload cycle doesn't duplicate content
- [ ] No JS console errors

---

## Files to Modify

- `packages/shared/src/ios-editor.ts` - Major refactor

---

## Helper Functions to Add

```typescript
function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
```

---

## Edge Case: Note Switching

When user navigates to a different note, we need a fresh Y.Doc. Options:

1. **Recreate Y.Doc and rebind Collaboration** - complex
2. **Recreate entire editor** - already happening (view recreates on note change)

Since NoteEditorView recreates when note.id changes, the entire TipTapWebView is rebuilt, which means we get a fresh editor and Y.Doc automatically. No special handling needed.
