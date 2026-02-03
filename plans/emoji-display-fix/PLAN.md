# Emoji Display Fix - Implementation Plan

**Overall Progress:** `80%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

## Root Cause Analysis

### Bug 1 & 2: Emojis don't display in note list and breadcrumb

Note titles are extracted as plain `textContent` from ProseMirror (`TipTapEditor.tsx:691`), which yields raw shortcodes like `:smile:` instead of rendered emojis. These shortcodes are stored in the database and displayed verbatim in:

- `DraggableNoteItem.tsx:127` (note list sidebar title)
- `DraggableNoteItem.tsx:145` (content preview)
- `NoteBreadcrumb.tsx:152` (breadcrumb above editor)

**Fix:** Create a React component `EmojiText` that parses text for `:shortcode:` patterns and renders them as actual emojis (unicode spans or `<img>` tags for custom emojis). Also create a plain-text utility `replaceEmojiShortcodes()` for `document.title` in `App.tsx:341` (which can only use text, not React).

### Bug 3: Pressing space near emoji creates duplicate

The `emoji-hidden` CSS class uses `display: none` (`tipTapEditorStyles.ts:249`). This is a known problematic pattern in `contenteditable` - browsers cannot properly handle cursor placement and text insertion near `display: none` elements, leading to content duplication when typing at the boundary.

**Fix:** Replace `display: none` with a contenteditable-safe hiding technique (`font-size: 0` + supporting CSS). Must override the `font-size: 1.25em` from the parent `.emoji` class.

## Tasks

- [x] 🟩 **Step 1: Fix duplicate emoji bug (Bug 3)**
  - [x] 🟩 Write test: insert space after emoji shortcode doesn't duplicate content
  - [x] 🟩 Change `emoji-hidden` CSS from `display: none` to contenteditable-safe hiding
  - [x] 🟩 Verify existing emoji tests still pass
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Create `EmojiText` component and `replaceEmojiShortcodes` utility (Bugs 1 & 2)**
  - [x] 🟩 Write test: `replaceEmojiShortcodes` converts unicode shortcodes to unicode chars (8 tests)
  - [x] 🟩 Write test: `EmojiText` renders correctly (9 tests: unicode, custom img, plain, mixed, unknown, empty, adjacent, className, default element)
  - [x] 🟩 Implement `replaceEmojiShortcodes` in `packages/shared/src/emojis/emoji-shortcode-replacer.ts`
  - [x] 🟩 Implement `EmojiText` React component in `packages/desktop/src/renderer/src/components/EmojiText/EmojiText.tsx`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Integrate into note list (Bug 1)**
  - [x] 🟩 Replace plain title rendering in `DraggableNoteItem.tsx` with `EmojiText`
  - [x] 🟩 Replace plain content preview rendering in `DraggableNoteItem.tsx` with `EmojiText`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Integrate into breadcrumb and window title (Bug 2)**
  - [x] 🟩 Replace plain title rendering in `NoteBreadcrumb.tsx` with `EmojiText`
  - [x] 🟩 Use `replaceEmojiShortcodes` for `document.title` in `App.tsx`
  - [x] 🟩 Update PLAN.md

- [ ] 🟥 **Step 5: Run CI and finalize**
  - [ ] 🟥 Run full test suite
  - [ ] 🟥 Code review
  - [ ] 🟥 Update PLAN.md with final status

## Deferred Items

- None

## Design Compliance

- No ADRs directly apply to this fix (emoji rendering is UI-only, does not affect storage, CRDT, or IPC)
- The CRDT stores `:shortcode:` text and that remains unchanged - we only change display rendering

## Critique Notes

- CSS specificity: `.emoji-hidden` must override `.emoji` font-size. Using combined `.emoji.emoji-hidden` selector if needed.
- The existing code creates two overlapping inline decorations on the same shortcode range (one for styling, one for hiding). Not addressing in this PR but noted as potential simplification.
- `replaceEmojiShortcodes` only handles unicode emojis (custom emojis need `<img>` tags which aren't possible in plain text contexts like `document.title`). Custom shortcodes will be left as-is in plain text.
