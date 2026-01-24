# Plan Review Questions - Phase 1

## Context

During plan critique, I discovered that desktop uses **TWO separate extensions** for the collapse feature, but the current plan only mentions one:

### Desktop Architecture

1. **CollapsibleHeading.ts** (349 lines)
   - Adds `collapsed` attribute to heading nodes
   - Renders toggle button UI in node view
   - Provides keyboard shortcuts (Mod-., Mod-Shift-.)
   - Auto-assigns heading IDs via appendTransaction plugin

2. **CollapseDecorations.ts** (177 lines) - **SEPARATE EXTENSION**
   - Reads `collapsed` attribute from headings
   - Calculates which content falls under collapsed headings
   - Applies ProseMirror decorations with `.collapsed-content` CSS class
   - **This is what actually hides the content**

Without CollapseDecorations, the toggle button updates the `collapsed` attribute but **nothing visually hides**.

---

## Q1: CollapseDecorations Extension (CRITICAL)

**Current plan only includes CollapsibleHeading.** How should we handle the collapse functionality?

### Option A: Port Both Extensions (Recommended)

**Pros:**

- ✅ Feature parity with desktop
- ✅ Reuses proven architecture
- ✅ Collapse feature actually works
- ✅ Consistent codebase patterns

**Cons:**

- ⚠️ More work (~177 extra lines to port)
- ⚠️ Two files instead of one
- ⚠️ More complex bundle (though still small - ~3-4KB total)

**Plan impact:** Add Step 2b to create CollapseDecorations extension with tests

### Option B: Merge Into Single Extension

**Pros:**

- ✅ Simpler - one file instead of two
- ✅ Smaller bundle
- ✅ iOS-specific optimized implementation

**Cons:**

- ❌ Diverges from desktop patterns
- ❌ Harder to maintain (desktop changes won't port cleanly)
- ❌ Need to understand both codebases deeply to merge correctly

**Plan impact:** Expand Step 2 to include decoration logic in CollapsibleHeading

### Option C: Skip Collapse Feature (Minimal Fix)

**Pros:**

- ✅ Simplest - just adds heading IDs
- ✅ Smallest change
- ✅ Directly fixes the scroll issue

**Cons:**

- ❌ Contradicts Q1 answer ("port the full extension")
- ❌ No feature parity with desktop
- ❌ Still adds toggle UI but it does nothing (confusing UX)
- ❌ Wasted effort on touch-optimized toggles

**Plan impact:** Strip collapse-related code from CollapsibleHeading, keep only heading IDs

## port both

## Q2: CSS Styling Location

Where should we add the CSS for heading styles?

### Context

Desktop has styles in `tipTapEditorStyles.ts:752-798`:

- `.heading-wrapper` (flex container)
- `.heading-collapse-toggle` (toggle button positioning/size)
- `.collapsed-content` (hidden content, if using CollapseDecorations)

iOS editor might handle styles differently.

**Options:**

1. Add inline styles in the node view (CollapsibleHeading.ts)
2. Add to ios-editor.ts existing styles
3. Create separate CSS file
4. Add to ios-editor.html `<style>` block

**Recommendation:** Check existing ios-editor.ts style patterns and follow those.

## Agree with recommendation

## Q3: Bundle Size Threshold

Step 6 says "verify bundle size increase is reasonable" but doesn't define thresholds.

**What bundle size increase is acceptable?**

**Context:**

- CollapsibleHeading alone: ~2-3KB
- CollapsibleHeading + CollapseDecorations: ~3-5KB
- Current ios-editor-bundle.js: ? KB (unknown)

**Recommendation:** Define threshold now (e.g., "< 10KB increase is acceptable"). If exceeded, we can optimize or reconsider approach.

## Whatever it is is fine.

## Q4: Performance Testing for Decorations

If we include CollapseDecorations, it recalculates decorations on every document change. This could impact performance on large documents.

**Should we add performance testing to the plan?**

**Options:**

1. Skip - assume it's fast enough (desktop works fine)
2. Add basic timing in tests (measure decoration calculation)
3. Add manual performance testing in Step 7 (large document with many headings)

**Recommendation:** Add basic timing in unit tests (cheap to add, catches regression).

## basic timing in unit tests

## Recommendations Summary

| Question                | Recommendation            | Reason                              |
| ----------------------- | ------------------------- | ----------------------------------- |
| Q1: CollapseDecorations | **Option A: Port both**   | Feature parity, proven architecture |
| Q2: CSS Location        | Check ios-editor patterns | Consistency with existing code      |
| Q3: Bundle Threshold    | **< 10KB acceptable**     | Room for both extensions            |
| Q4: Performance Testing | **Basic timing in tests** | Cheap, catches issues early         |

---

## Next Steps

1. User answers Q1-Q4
2. Update PLAN.md based on answers
3. Link CRITIQUE.md from PLAN.md
4. Proceed to Phase 4: Implementation
