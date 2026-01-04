# Plan Critique Questions

## Critical Issue: Phase Ordering

### Current Order

1. Phase 1: Activity Sync Infrastructure (Swift)
2. Phase 2: Push Updates to Open Editor
3. Phase 3: Switch to Collaboration Extension
4. Phase 4: Integration Testing

### Problem

Phase 3 (Collaboration Extension) is the **core fix for the content duplication bug**. With the current order:

- After Phase 1+2: Live updates work, but concurrent edits still cause duplication
- We can't properly verify Phase 1+2 works correctly until Phase 3 is done

### Proposed Reorder

**Phase 1: Switch to Collaboration Extension** (current Phase 3)

- Fix the duplication bug first
- Can be tested immediately on a single device: edit → save → reload → verify no duplication
- No dependency on Swift changes

**Phase 2: Activity Sync Infrastructure** (current Phase 1)

- Swift-side ActivitySync class
- 3-second polling
- Testable with log output

**Phase 3: Push Updates to Open Editor** (current Phase 2)

- Wire up Swift → JS communication
- Full end-to-end live updates
- Testable with two devices

**Phase 4: Integration Testing** (unchanged)

### Question

**Do you agree with reordering to fix Collaboration Extension first?**

This gets us:

1. Faster feedback on the critical duplication bug fix
2. Ability to test concurrent edits earlier
3. Cleaner testing of ActivitySync (won't be confused by duplication issues)

## yes

## Risk: Editor Recreation on Note Switch

Phase 3 notes that the Collaboration extension binds to a specific Y.Doc. When switching notes, we may need to recreate the entire editor.

**Current behavior**: Editor is created once, content is loaded via `loadFromYjs()`.

**With Collaboration**: Options are:

1. Recreate editor for each note (safest, slight performance cost)
2. Destroy/recreate Y.Doc and rebind (may cause issues)
3. Use Y.Doc subdocs (complex)

### Question

**Is editor recreation per note acceptable?**

Looking at NoteEditorView.swift, it seems like the editor might already be recreated when navigating between notes (the view gets recreated). If so, this is a non-issue.

## It's fine

## Missing: Debug Tooling

The plan lacks explicit debug tooling for development:

1. **ActivitySync logging** - should log every sync attempt, found changes, applied updates
2. **Manual sync trigger** - way to force ActivitySync check without waiting 3 seconds
3. **State inspection** - way to dump current Y.Doc state for debugging

### Suggestion

Add a task in Phase 1 (Swift ActivitySync) for:

- Verbose logging with `[ActivitySync]` prefix
- Optional: Debug menu item to trigger manual sync

---

## Missing: Dependency Check

Need to verify `@tiptap/extension-collaboration` is in shared package dependencies before Phase 3.

### Question

**Should I add a pre-implementation task to verify/add the dependency?**

## yes

## Risk Assessment

| Risk                                                     | Likelihood | Impact | Mitigation                                                    |
| -------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------- |
| Collaboration extension doesn't work with current schema | Low        | High   | Test early with existing note content                         |
| 3-second polling drains battery                          | Medium     | Medium | Profile battery usage, consider longer interval in background |
| Race condition: save during remote update                | Low        | Medium | Test concurrent typing scenarios                              |
| Y.Doc recreation breaks undo history                     | Medium     | Low    | Accept as known limitation per note switch                    |

---

## Summary of Questions

1. **Do you agree with reordering phases to fix Collaboration Extension first?** (Recommended: Yes)
2. **Is editor recreation per note acceptable?** (Likely yes if already happening)
3. **Should I add dependency verification task?** (Recommended: Yes)
4. **Any other risks or concerns I should address?**
