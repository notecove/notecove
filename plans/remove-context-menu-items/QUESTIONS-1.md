# Questions for Feature: Remove "Note Info" and "New Note" from Context Menu

## Relevant Design Documents

No specific ADRs are relevant for this simple UI change. The feature only involves removing menu items from an existing context menu component.

## Analysis Summary

The context menu items are defined in:

- **File:** `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanelContextMenus.tsx`
- **Lines 71-73:** "New Note" menu item
- **Lines 79-82:** "Note Info" menu item (with Electron-only check)

The props interface includes:

- `onNewNote: () => void;` (line 26)
- `onNoteInfo: () => void;` (line 30)

These are passed from `NotesListPanel.tsx` (lines 682, 686):

- `onNewNote={handleNewNoteFromMenu}`
- `onNoteInfo={handleNoteInfoFromMenu}`

## Questions (Resolved)

1. **Should the handler functions and props be removed entirely, or just the UI rendering?**
   - **Answer:** Clean it all up. Dead code lies. Remove menu items, props, handlers, and update mocks.

2. **E2E test impact - should the tests be deleted or modified?**
   - **Answer:** Delete tests that only check for these menu items. If a test checks other things too, just remove the checks for these menu items.
   - Analysis of affected tests:
     - `should have "New Note" option in context menu` - ONLY checks "New Note" is visible → **Delete**
     - `should create new note from context menu` - Tests creating note via context menu → **Delete**

## Verification Strategy

**Automated Testing:**

- E2E tests: The existing `note-context-menu.spec.ts` already covers context menu behavior. We can add negative assertions to verify these items are NOT present.
- Unit tests: There are no existing unit tests for `NotesListPanelContextMenus.tsx`. Given the simplicity of this change, unit tests may be overkill.

**Manual Verification:**
None required - E2E tests can fully verify this behavior.

| Strategy  | Tests                                                                              | Status   |
| --------- | ---------------------------------------------------------------------------------- | -------- |
| E2E Tests | Modify `note-context-menu.spec.ts` to assert "New Note" and "Note Info" are absent | 🟥 To Do |

## Impact Assessment

**Files to modify:**

1. `NotesListPanelContextMenus.tsx` - Remove menu items and props from interface
2. `NotesListPanel.tsx` - Remove handler functions and prop passing
3. `note-context-menu.spec.ts` - Update/delete tests
4. Potentially: `useNoteContextMenu.ts` - If handlers are defined there

**Files with mock updates needed:**

1. `__tests__/App.test.tsx` - Has mock for `onNoteInfo` (line 133)
2. `__tests__/multi-sd-bugs.test.tsx` - Has mocks for both (lines 108, 117)

This is a straightforward removal with no architectural implications.

## Website Documentation

No website documentation update needed - this removes functionality rather than adding it, and these context menu items were not documented as features.
