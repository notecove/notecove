# Plan Questions

## Critical Questions Before Implementation

### Q1: Should we check if TipTap's built-in Selection extension already solves this?

TipTap has a [Selection extension](https://tiptap.dev/docs/editor/extensions/functionality/selection) that's designed to preserve selection state. Before writing a custom implementation, should we:

1. Install and test the built-in Selection extension first
2. See if it solves the problem out of the box
3. Only write custom code if the built-in extension is insufficient

**Recommendation:** Test the built-in extension first during Step 1 investigation. It may save significant implementation time.

## YES, agree

### Q2: Alternative approach - could this be simpler?

Instead of a complex ProseMirror plugin with decorations, could we simply:

1. **For selection loss:** Add a `handleDOMEvents.blur` handler that prevents the default blur behavior when there's a selection?
2. **For scroll issue:** Just check `editor.state.selection.empty` in the onClick handler before calling `focus('end')`?

This would be much simpler code with less risk. Should we try the simple approach first?

**Recommendation:** Yes, try the simple approach in Step 1, only move to decorations if the simple approach has unacceptable side effects.

## AGREE

### Q3: Do we need tests before we know the root cause?

The updated plan now has manual investigation first, which is good. But should we:

- (A) Write tests after manual investigation confirms the root cause (current plan)
- (B) Write tests only after we've implemented a potential fix and want to verify it works
- (C) Write tests before investigation to document the bug, even if we don't know the exact cause

**Current plan uses (A), which seems best for TDD.**

## A

### Q4: Should we create a debug mode for this?

During investigation, we'll add console logs. Should we:

- (A) Remove all debug logs after fixing (clean code)
- (B) Keep debug logs but gated behind a DEBUG flag (easier future debugging)
- (C) Keep minimal logging for production (helpful for user bug reports)

**Recommendation:** (B) - Keep debug logs behind a flag, similar to how WebLink.ts uses `const DEBUG = false` at the top.

## B

### Q5: Performance concern - is this optimization premature?

I noted "Performance considerations" for large selections and decoration overhead. But:

- This is a bug fix, not a feature
- We should fix the bug first, optimize later if needed
- Decoration overhead is likely minimal

Should we remove the performance concerns from the plan to avoid premature optimization?

**Recommendation:** Keep the concerns documented but don't let them block implementation. We can profile later if users report issues.

## agree

## Confirmation

These questions are **optional clarifications** - I can proceed with the current plan as-is, making reasonable decisions during implementation. But if you have strong preferences on any of these, let me know.

Otherwise, say **'continue'** to proceed to Phase 4 (Implementation).
