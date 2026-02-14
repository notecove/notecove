# Questions for Removing Cmd-` Cycling Feature

## Summary of Understanding

The Cmd-`shortcut for cycling between project windows was added as part of the task tracking system (see`plans/update-task-tracking-plan/PLAN.md` line 332). It's implemented in:

1. **Code**: `packages/desktop/src/main/menu.ts` (lines 667-716)
   - `Next Project Window` with `CmdOrCtrl+\`` accelerator
   - `Previous Project Window` with `CmdOrCtrl+Shift+\`` accelerator

2. **Documentation**: `website/features/tasks-projects.md` (lines 151-152)
   - Documents the keyboard shortcuts

## Problem Statement

On macOS, `Cmd-\`` is the native shortcut for cycling between windows of the current application. By overriding this in Electron's menu, we restricted it to only cycle between _project_ windows, excluding:

- The main NoteCove window
- Any other NoteCove windows

This is worse than the default OS behavior, which cycles between ALL NoteCove windows.

## Changes Required

1. Remove the two menu items from `menu.ts`:
   - "Next Project Window" (Cmd+`)
   - "Previous Project Window" (Cmd+Shift+`)

2. Remove the separator that follows these items (if it becomes orphaned)

3. Update website documentation to remove mention of these shortcuts

## Relevant Design Documents

- No ADRs are directly relevant to this simple removal
- This does not affect storage, sync, IPC protocols, or testing strategies

## Verification Strategy

This is a simple removal with minimal verification needed:

| Strategy     | Description                                       | Status   |
| ------------ | ------------------------------------------------- | -------- |
| Manual Test  | Verify Cmd-` cycles all app windows after removal | Required |
| Visual Check | Confirm menu items are gone from Window menu      | Required |

**Why Manual?** This is a keyboard shortcut that interacts with OS-level window management. The correct behavior (cycling ALL windows) is provided by the OS, so we just need to verify we're not interfering with it.

No new automated tests are needed since we're removing functionality, not adding it.

## Questions

No questions - the scope is clear:

1. Remove the menu items and their handlers
2. Remove the separator if orphaned
3. Update the documentation
