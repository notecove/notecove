# Plan Critique Questions

## Build Process

**Question 1**: Issues 2 and 4 require modifying `packages/shared/src/ios-editor.ts` and rebuilding `ios-editor-bundle.js`.

What is the build command to regenerate the bundle? Is it:

- `pnpm --filter @notecove/shared build` ?
- A separate iOS-specific build step?
- Manual copy of built files to `packages/ios/NoteCove/CRDT/Resources/`?

I would guess either
pnpm --filter @notecove/shared build:ios-editor
or
pnpm --filter @notecove/shared build:ios

## Scribble Testing

**Question 2**: For Issue 4 (Scribble), testing requires an Apple Pencil or similar input device. Do you have access to test this, or should I focus on code review/analysis and have you do the manual testing?

I do have an apple pencil

## Snapshot Edge Case

**Question 3**: For Issue 5, should we skip saving snapshots for notes that are currently open in the editor? (To avoid race conditions with active editing)

My proposal: Only save snapshot during background sync if the note is NOT currently registered with `NoteEditorBridge.shared`.

makes sense
