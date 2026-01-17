# Phase 1 Questions - iOS Feature Parity

Based on my analysis of the codebase, I have the following questions to clarify before creating the implementation plan:

## 1. Delete Note & Recently Deleted Folder

**Context**: The desktop app has a full delete/restore/permanent delete workflow with a "Recently Deleted" virtual folder. The iOS app has:

- Database schema with `deleted` field (schema v11 matches desktop)
- DatabaseManager has `softDeleteNote()` method
- No CRDT delete methods visible (no `deleteNote()` in CRDTManager)
- No UI for deleting notes or viewing Recently Deleted

**Questions**:

- Should I implement the full delete workflow (soft delete → Recently Deleted → restore/permanent delete) like desktop?
- Or would you prefer a simpler iOS-native approach (e.g., swipe-to-delete with undo toast)?
- The desktop uses virtual folder IDs like `'recently-deleted'` or `'recently-deleted:sdId'` - should iOS use the same approach?
- Should the Recently Deleted folder appear in the sidebar folder tree, or as a separate section/tab?

Want the full delete workflow like desktop

## 2. App Icon Implementation

**Context**: I can see the desktop icon at `packages/desktop/icons/icon.png` - it's a nice teal/green rounded square with a note/bookmark design and "NoteCove" text.

**Questions**:

- Should I use the exact same icon.png from desktop, or is there a different iOS-specific version you'd prefer?
- For iOS, I need multiple sizes (AppIcon.appiconset with different @1x/@2x/@3x variants). Should I:
  - Generate these automatically from the desktop icon.png using a tool?
  - Ask you to provide pre-sized variants?
  - Use Xcode's built-in asset catalog to auto-generate from a single 1024x1024 source?

Nope same ones in packages/desktop/icons/ that are available in a few different sizes

## 3. Note List Folder Path Display

**Context**: Desktop shows `"SD Name / Folder / Path"` with a home icon before SD name. iOS currently shows just title, preview, and tags.

**Questions**:

- Where should the path be displayed in the note row?
  - Below the title (like a subtitle)?
    yes
- Should it use the same format as desktop (`"SD Name / Folder / Path"`) or a more compact iOS-native format?
  yes
- Should the SD name show when viewing "All Notes" across SDs, but hide when viewing a single SD's notes?
  yes

## 4. Tags Panel

**Context**: Desktop has a collapsible right sidebar panel with tag filtering (include/exclude with visual states). iOS uses a three-column NavigationSplitView.

**Questions**:

- Where should the tags panel appear on iOS?
  - As a fourth column (would work on iPad, not ideal on iPhone)?
  - As a bottom sheet/drawer that slides up?
  - As a toolbar button that presents a popover/sheet?
  - As a persistent panel above/below the note list?
- Should it have the same include/exclude filtering as desktop, or a simpler tap-to-filter approach?
- On iPhone (which collapses to 2 columns), how should tags be accessed?

## 5. Maximize Editor

**Context**: Not entirely clear what "maximize editor" means in the iOS context.

**Questions**:

- Do you mean:
  - Hide the sidebar and note list to show only the editor (full-screen focus mode)?
    yes
- Should this be a toggle button, or automatic based on device orientation/size?
  toggle button
- Should it remember the state between sessions?
  yes

## 6. Editor Header Path Display

**Context**: Desktop shows breadcrumb navigation like `SD Name › Folder › Path › Note Title` at the top of the editor.

**Questions**:

- Should iOS show the same breadcrumb format, or adapt to iOS conventions?
  what would it look like for ios conventions?
- Currently iOS uses `navigationTitle` which shows in the nav bar. Should I:
  - Replace the title with the full path?
    yes
- Should the path components be tappable for navigation (like desktop breadcrumbs)?
  yes

## 7. Create Note in Current Folder

**Context**: Desktop creates notes in the selected folder. iOS currently creates notes, but I need to verify the folder assignment logic.

**Questions**:

- When viewing "All Notes" (no folder selected), where should new notes be created?
  - Root level of active SD (folderId = nil)?
    yes
- Should there be a visual indicator showing where the note will be created before tapping the "New Note" button?
  no

## 8. Website Documentation

**Questions**:

- Should these iOS features be documented on the website?
- If yes, should I create a separate `website/features/ios/` section or add iOS-specific notes to existing feature docs?
  ios specific notes to existing feature docs
- Some of these features bring iOS to parity with desktop - should the docs reflect platform-specific availability?
  yes

## 9. Testing & CI

**Questions**:

- Are there existing iOS tests I should run, or should I add new tests for these features?
  there are some in packages/ios/scripts/ci-local.sh

- What's the iOS equivalent of running `pnpm lint`, `pnpm typecheck`, `pnpm test` before committing?
  No idea. what do you have?

- Should I test on both iPhone and iPad simulators, or physical devices?

Both ipad and iphone

## 10. Implementation Priority

**Context**: You've listed 7 features. Some are quick (app icon), others are complex (tags panel with filtering).

**Questions**:

- Should I implement all features in one phase, or break into sub-phases?
- Any features that are higher priority than others?
- Any features you'd be okay deferring to a future iteration?

if they can be done in one phase, that's fine. I just want all of them, no deferrals.
