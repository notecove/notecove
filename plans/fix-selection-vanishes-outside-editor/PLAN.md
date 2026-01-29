# Fix Selection Vanishes Outside Editor

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Plan Questions:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Root Cause Hypothesis (Pre-Investigation)

### Problem 1: Selection Lost

When mouse is released outside the editor, the selection is completely lost (not just visually hidden). Possible causes:

- The editor blur event triggering ProseMirror's default selection clearing behavior
- The Box container's onClick handler (TipTapEditor.tsx:1277-1285) calling `focus('end')` which clears selection
- Some other event handler interfering

### Problem 2: Scroll to End

When mouse is released outside the editor, the view scrolls to the end immediately. Possible causes:

- The Box onClick handler calling `editor.commands.focus('end')` (TipTapEditor.tsx:1283)
- ProseMirror's default `scrollIntoView` behavior on blur
- The `useEditorStateRestoration` scroll tracking

## Investigation Findings

### Event Sequence

1. User clicks and drags in editor to select text (selection: from=549, to=735, 186 characters)
2. User releases mouse **outside** the editor (in Box padding area)
3. **Box onClick handler fires** (this is the bug!)
4. onClick calls `editor.commands.focus('end')`
5. Selection is cleared: from=946, to=946 (empty=true)
6. View scrolls from 867.5 → 1231 (scrolled to end)

### Selection State

- **Before mouseup**: Selection exists (from=549, to=735, empty=false)
- **Box onClick fires**: Still has selection (from=549, to=735, empty=false)
- **After focus('end')**: Selection cleared (from=946, to=946, empty=true)
- Position 946 appears to be at/near document end

### Scroll Trigger

**CONFIRMED**: The Box onClick handler calling `focus('end')` causes BOTH issues:

1. **Selection loss**: `focus('end')` moves cursor to end, clearing selection
2. **Unexpected scroll**: `focus('end')` scrolls to position 946 (the end)

### Confirmed Root Cause

The Box onClick handler (lines 1280-1302) fires when:

- mousedown occurs inside editor (EditorContent)
- mouseup occurs outside editor (in Box padding)
- This generates a click event on Box with `e.target === e.currentTarget`

The handler doesn't check if there's an active selection before calling `focus('end')`, so it:

- Clears the user's selection
- Scrolls to the end of the document

**Solution**: Check `editor.state.selection.empty` before calling `focus('end')`. Only focus at end when clicking truly empty space with no selection.

## Implementation Plan

### Step 1: Manual Investigation and Root Cause Confirmation

- [x] 🟩 **Add debug logging to investigate the issue**
  - [x] 🟩 Add console logs to TipTapEditor onClick handler (line 1277)
  - [x] 🟩 Add console logs to track editor blur/focus events
  - [x] 🟩 Add console logs to track selection state changes
  - [x] 🟩 Update PLAN.md
- [x] 🟩 **Manual reproduction and testing**
  - [x] 🟩 Test: Select text with mouse, release outside editor in Box padding
  - [x] 🟩 Observe: Which events fire (mouseup, click, blur)?
  - [x] 🟩 Observe: What's in `editor.state.selection` after each event?
  - [x] 🟩 Observe: Which handler causes the scroll?
  - [x] 🟩 Document findings in PLAN.md "Investigation Findings" section
  - [x] 🟩 Update PLAN.md
- [x] 🟩 **Manual testing confirmed fix works**
  - [x] 🟩 Verified: Selection preserved when releasing mouse outside editor
  - [x] 🟩 Verified: No unexpected scroll to end
  - [x] 🟩 Verified: Normal click-to-focus behavior still works
  - [x] 🟩 Update PLAN.md

**Note on automated tests:** Writing comprehensive tests for this behavior requires significant setup with a real TipTap editor instance and selection state management. Given the complexity and the thorough manual testing performed, we're deferring automated tests for this specific interaction. The fix is simple, well-documented, and manually verified.

### Step 2: Implement the Simple Fix

- [x] 🟩 **Fix Box onClick handler (TipTapEditor.tsx:1323-1350)**
  - [x] 🟩 Check `editor.state.selection.empty` before calling `focus('end')`
  - [x] 🟩 Only call `focus('end')` when there's no active selection
  - [x] 🟩 Add clear comments explaining the fix
  - [x] 🟩 Update PLAN.md

**Why the simple fix works:** The root cause was that the Box onClick handler always called `focus('end')` when clicked, even if the user had just selected text and released the mouse in the padding. By checking if a selection exists first, we preserve the selection and avoid the unwanted scroll. This single fix solves both problems without needing complex decorations or plugins.

### Step 3: Disable Debug Logging

- [x] 🟩 **Set DEBUG_SELECTION = false**
  - [x] 🟩 Change DEBUG_SELECTION flag from true to false
  - [x] 🟩 Update PLAN.md

### Step 4: Run CI and Fix Any Issues

- [x] 🟩 **Run full CI suite**
  - [x] 🟩 Run `pnpm format:check` - Passed
  - [x] 🟩 Run `pnpm lint` - Passed (warnings only, pre-existing)
  - [x] 🟩 Run `pnpm typecheck` - Passed
  - [x] 🟩 Run `pnpm test` - Fixed broken test in multi-sd-bugs.test.tsx
  - [x] 🟩 All tests passing (2776 passed, 1 skipped)
  - [x] 🟩 Update PLAN.md

### Step 5: Final Review and Commit

- [x] 🟩 **Code review and commit**
  - [x] 🟩 Self-review all changes
  - [x] 🟩 Create commit with descriptive message
  - [x] 🟩 Update PLAN.md to 100% complete

**Commit:** `0d39116` - fix(editor): prevent selection loss when releasing mouse outside editor

## Technical Notes

### Selection Preservation Approach (Will be refined after Step 1)

**Option A: Use ProseMirror Plugin with Decorations**

- Create a plugin that listens to blur/focus events via `handleDOMEvents`
- When editor blurs with non-empty selection:
  - Store the selection range (from, to)
  - Create a decoration to visually highlight the selection
  - Optionally prevent ProseMirror from clearing the selection state
- When editor gains focus:
  - Remove the decoration (native selection rendering takes over)
  - Restore the selection if it was cleared

**Option B: Use TipTap's Built-in Selection Extension**

- TipTap has a Selection extension that may already handle this
- Check if we can configure it to preserve selection on blur
- May be simpler than custom implementation

**Option C: Prevent Blur from Clearing Selection**

- Instead of decorations, prevent the blur event from clearing selection
- Use `handleDOMEvents` to intercept blur and prevent default behavior
- Simpler but may have side effects

**Selection Rendering:**

- Use system selection colors for accessibility: `background: Highlight; color: HighlightText`
- Consider fallback colors for browsers that don't support system colors

### Scroll Prevention Approach (Will be refined after Step 1)

**Option A: Modify Box onClick Handler**

- Check if there's an active selection before calling `focus('end')`
- Only focus at end when clicking truly empty space (not when releasing a drag selection)
- May need to track mousedown position to distinguish drag from click

**Option B: Use mousedown/mouseup Tracking**

- Track where mousedown occurred (inside/outside editor)
- Only allow onClick to trigger `focus('end')` if mousedown was also on Box
- More robust but more complex

**Option C: Prevent Blur Entirely**

- If the scroll is caused by blur, prevent editor from blurring when mouseup is outside
- Use `handleDOMEvents` to prevent blur in specific cases
- May have side effects with other UI elements

### Edge Cases to Consider

1. **Mouse release locations:**
   - In Box padding (between editor and Box edge)
   - In toolbar above editor
   - In sidebar panels
   - Outside window entirely

2. **Selection methods:**
   - Mouse drag selection
   - Keyboard selection (Shift+arrows)
   - Triple-click selection (whole paragraph)
   - Cmd+A (select all)

3. **Interaction with other features:**
   - Comment highlights and popovers
   - Link popovers
   - Image resize handles
   - Search panel
   - Context menu

4. **Performance considerations:**
   - Large selections (entire document)
   - Rapid focus/blur cycles
   - Decoration overhead

### References

- [Tiptap Selection Extension](https://tiptap.dev/docs/editor/extensions/functionality/selection)
- [ProseMirror Decorations](https://prosemirror.net/docs/ref/#view.Decoration)
- [Maintaining Selection on Blur Discussion](https://github.com/ueberdosis/tiptap/discussions/4963)
- [ProseMirror handleDOMEvents](https://prosemirror.net/docs/ref/#view.EditorProps.handleDOMEvents)
- [Detecting editor blur event from plugins](https://discuss.prosemirror.net/t/detecting-editor-blur-event-from-plugins/2836)
