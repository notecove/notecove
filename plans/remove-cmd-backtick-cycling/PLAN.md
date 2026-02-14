# Feature Implementation Plan: Remove Cmd-` Cycling

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Remove the custom Cmd-` and Cmd-Shift-` keyboard shortcuts that were added to cycle between project windows. These shortcuts override macOS's native window cycling behavior, which is undesirable since the native behavior cycles between ALL application windows (not just project windows).

## Tasks

- [x] 🟩 **Step 1: Remove menu items from menu.ts**
  - [x] 🟩 Remove separator at line 666 (would be consecutive with line 717's separator)
  - [x] 🟩 Remove "Next Project Window" menu item (lines 667-691)
  - [x] 🟩 Remove "Previous Project Window" menu item (lines 692-716)
  - [x] 🟩 Remove unused `projectWindowManager` from destructuring (line 77)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Update website documentation**
  - [x] 🟩 Remove keyboard shortcuts from `website/features/tasks-projects.md` (lines 149-152)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Run CI checks**
  - [x] 🟩 Run format, lint, typecheck, test
  - [x] 🟩 Fix issues (formatting + unused variable)
  - [x] 🟩 Update PLAN.md with final status

## Deferred Items

None

## Files Modified

| File                                 | Change                                                           |
| ------------------------------------ | ---------------------------------------------------------------- |
| `packages/desktop/src/main/menu.ts`  | Removed separator + two menu items + unused variable destructure |
| `website/features/tasks-projects.md` | Removed keyboard shortcut documentation                          |

## Design Compliance

- No ADRs relevant to this change
- Simple removal, no new patterns introduced
