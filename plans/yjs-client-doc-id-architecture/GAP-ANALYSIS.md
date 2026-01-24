# Gap Analysis: Should Be vs Current Behavior

This document compares the correct behavior (SHOULD-BE.md) with current behavior (CURRENT-BEHAVIOR.md) and identifies specific fixes needed.

---

## 1. Gap Summary

| Aspect                 | Should Be                          | Current                          | Gap              |
| ---------------------- | ---------------------------------- | -------------------------------- | ---------------- |
| Opening note (no edit) | No updates written                 | 769-byte update written          | **MAJOR**        |
| Opening note (no edit) | Timestamp unchanged                | Timestamp updated                | **MAJOR**        |
| TipTap initialization  | No updates generated (or filtered) | Updates generated and sent       | **ROOT CAUSE**   |
| Filtering in renderer  | Filter updates during loading      | Filtering code was removed       | **FIX LOCATION** |
| Reasoning for removal  | N/A                                | "Main needs renderer's clientID" | **INCORRECT**    |

---

## 2. Root Cause Analysis

### The Incorrect Assumption

The code comment in `useNoteSync.ts:120-130` states:

> "We need to send TipTap's initialization updates to main even during loading so that main's state vector includes renderer's client ID. Without this, subsequent typing updates from renderer won't apply because main doesn't know about renderer's client."

**This is incorrect.** According to Yjs documentation:

- Yjs handles unknown clientIDs automatically
- When `Y.applyUpdate()` receives an update with an unknown clientID, it simply adds that clientID to the state vector
- There's no "registration" step needed

### The Actual Behavior

When a user types AFTER loading:

1. TipTap generates an update with renderer's clientID
2. Renderer sends it to main
3. Main's Y.Doc receives the update
4. Yjs sees an unknown clientID and adds it to the state vector
5. Update is applied successfully

The initialization updates are NOT needed for this to work.

---

## 3. Specific Deviations

### Deviation 1: TipTap Generates Initialization Updates

**Should**: TipTap should recognize that the loaded content matches the Y.Doc and NOT generate updates.

**Current**: TipTap/y-prosemirror generates a ~769-byte update during initialization.

**Why it happens**: The y-prosemirror sync plugin compares ProseMirror state against an "empty document" template. If there's content, it thinks something changed.

**Fix options**:

1. Use `initProseMirrorDoc()` properly (complex, may require TipTap changes)
2. Filter out the updates in renderer (simpler, what was previously done)
3. Filter out the updates in main based on timing or content comparison

### Deviation 2: Renderer Doesn't Filter During Loading

**Should**: Updates during the loading phase should be filtered out.

**Current**: The filtering code was removed based on incorrect reasoning.

**Fix**: Re-enable filtering during `isLoadingRef.current`, OR add an 'init' origin marker.

### Deviation 3: Main Updates Timestamp for All Updates

**Should**: Only update timestamp for real user edits.

**Current**: Every `applyUpdate()` call updates the timestamp.

**Fix options**:

1. Add origin parameter to `applyUpdate()` and check it before updating timestamp
2. Compare content before/after and only update if changed
3. Let renderer tell main whether this is a "real" edit

---

## 4. Proposed Fix Strategy

### Primary Fix: Re-enable Loading Filter in Renderer

**Location**: `useNoteSync.ts:108-173`

**Change**: Re-enable the commented-out code that filters updates during loading:

```typescript
// Re-enable this:
if (isLoadingRef.current) {
  console.log(`[useNoteSync] Ignoring update during loading (origin=${String(origin)})`);
  return;
}
```

**Rationale**:

- This was the original behavior before the incorrect "fix"
- It's the simplest change with lowest risk
- The reasoning for removing it was incorrect

### Backstop 1: Editor Readonly During Load

**Location**: `useNoteSync.ts` or `TipTapEditor.tsx`

**Current**: Editor is set to `editable: false` during construction, then `setEditable(true)` after load completes.

**This already exists** (see `useNoteSync.ts:266`): `editor.setEditable(!readOnly)` is called after loading.

**Verify**: Ensure this happens BEFORE clearing `isLoadingRef.current`.

### Backstop 2: Content Change Check in Main

**Location**: `crdt-manager.ts:448-473`

**Change**: Before updating timestamp, compare content before/after:

```typescript
// Only update timestamp if content actually changed
const beforeContent = state.noteDoc.getContentText();
// ... apply update ...
const afterContent = state.noteDoc.getContentText();
if (beforeContent !== afterContent) {
  state.noteDoc.updateMetadata({ modified: now });
}
```

**Rationale**: Even if spurious updates leak through, this prevents timestamp updates.

---

## 5. Risk Assessment

### Risk: Re-enabling loading filter breaks typing

**Likelihood**: Low
**Reasoning**: The filter only applies during `isLoadingRef.current`. By the time user types, loading is complete.
**Mitigation**: E2E test for typing after load.

### Risk: Some edge case requires initialization updates

**Likelihood**: Very low
**Reasoning**: Yjs documentation explicitly says unknown clientIDs are handled automatically.
**Mitigation**: If typing breaks, the fix is immediately visible (nothing persists). Easy to debug.

### Risk: y-prosemirror behavior changes

**Likelihood**: Low
**Reasoning**: We're filtering, not modifying y-prosemirror.
**Mitigation**: If a future update generates REAL content during init, the E2E test would fail.

---

## 6. Implementation Order

1. **Write E2E test** for correct behavior (should fail currently)
2. **Re-enable loading filter** in useNoteSync.ts
3. **Run E2E test** - should pass
4. **Run full test suite** - verify no regressions
5. **(Optional)** Add content change check as backstop
6. **(Optional)** Clean up incorrect comment

---

## 7. Success Metrics

After fix:

- [ ] Opening a note logs: `Ignoring update during loading`
- [ ] Modified timestamp is unchanged after opening (no edit)
- [ ] CRDT log has no new entries after opening (no edit)
- [ ] Typing DOES update timestamp and persist
- [ ] Cross-window sync still works
- [ ] Undo/redo still works
