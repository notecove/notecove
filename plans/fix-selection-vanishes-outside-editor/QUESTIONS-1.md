# Questions: Selection Vanishes Outside Editor

## Understanding of the Issue

Based on my analysis, the bug has **two distinct problems**:

### Problem 1: Selection Visual Disappears

When you drag to select text and release the mouse outside the editor bounds, the selection highlight vanishes even though the text remains selected in the ProseMirror state. This is caused by the editor losing focus when the mouse is released outside its bounds.

**Root cause:** When the browser's `blur` event fires on the editor (because mouseup occurred outside the contenteditable area), the browser's native selection rendering disappears. ProseMirror/TipTap doesn't prevent this by default.

**Solution approach:** Use a ProseMirror plugin with decorations to render a visual highlight when the editor is blurred but has a non-empty selection. This is a known pattern - TipTap even has a built-in `Selection` extension for this purpose, and there's also a pattern using `OnBlurHighlight` decorations.

### Problem 2: Unexpected Scrolling

When releasing the mouse outside the editor, the note sometimes scrolls unexpectedly.

**Likely root cause:** When the editor loses focus (blur event), the browser may scroll to reset position, OR there's some interaction with the scroll position tracking in `useEditorStateRestoration.ts` that's getting triggered. Additionally, TipTap's default behavior or the click handler on the outer Box container (lines 1277-1285 in `TipTapEditor.tsx`) could be interfering.

The click handler at line 1277-1285 does:

```tsx
onClick={(e) => {
  if (e.target === e.currentTarget && editor && !isLoading) {
    editor.commands.focus('end');
  }
}}
```

If the mouseup outside the editor bubbles up to this handler, it could be calling `focus('end')` and scrolling the view.

## Questions for Clarification

### Q1: Behavior Confirmation

When you say "the selection vanishes," do you mean:

- (A) The blue/highlight color disappears but the text is still technically selected (if you press Cmd+C, it still copies)?
- (B) The selection is completely lost (pressing Cmd+C would not copy the previously selected text)?

**My assumption:** Based on ProseMirror's behavior, I believe it's (A) - the visual disappears but the ProseMirror state retains the selection.

I believe B, but it could be A -- I've never tried Command-C'ing after it happened.

### Q2: Scroll Behavior Details

For the scrolling issue:

- Does the scroll happen immediately on mouseup, or shortly after?
- Does it scroll to a specific location (like the top, or the cursor position, or the end)?
- Does this happen every time, or only sometimes?

scrolling happens immediately on mouse up
It tends to go to the end
It's been hard to reproduce, as it took me a while to figure out even what was going on. But if I do it and it happens, I can keep doing it over and over and it keeps happening.

### Q3: Platform Scope

This is a desktop application bug. Should the fix:

- (A) Only target the desktop app (which is what I'll implement)
- (B) Be implemented in a way that could later be reused for mobile editors?

**My assumption:** (A) - Desktop only for now, as it's in the `packages/desktop` folder.

A - I've not noticed it happening on ios

### Q4: Selection Appearance When Blurred

When the editor is blurred but has a selection, what should the selection look like?

- (A) Same appearance as the browser's native selection (blue highlight) - though this may be hard to match exactly
- (B) A slightly different appearance to indicate the editor isn't focused (e.g., gray highlight)
- (C) Match system `::selection` colors using CSS `Highlight` and `HighlightText` colors

**My assumption:** (C) seems most appropriate for consistency.

C

### Q5: Website Documentation

This is a bug fix, not a new feature. I don't believe it needs website documentation updates. Do you agree?

agree
