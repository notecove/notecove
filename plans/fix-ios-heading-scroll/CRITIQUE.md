# Plan Critique - Staff Engineer Review

**Date**: 2026-01-23
**Reviewer**: Claude (Staff Engineer Mode)
**Plan Version**: PLAN.md v1 (0% complete)

---

## Critical Finding: Missing CollapseDecorations Extension

### Issue

The desktop implementation uses **TWO separate extensions** to provide collapse functionality:

1. **CollapsibleHeading** (`CollapsibleHeading.ts`)
   - Adds `collapsed` attribute to headings
   - Renders toggle button UI
   - Provides keyboard shortcuts
   - Auto-assigns heading IDs

2. **CollapseDecorations** (`CollapseDecorations.ts`)
   - **Separate extension** that reads `collapsed` attribute
   - Applies ProseMirror decorations to hide content
   - Adds `.collapsed-content` CSS class to hidden nodes
   - Calculates which content falls under collapsed headings

**Current plan only mentions CollapsibleHeading.** Without CollapseDecorations, the toggle button will update the `collapsed` attribute but **nothing will visually hide**.

### Evidence

From `packages/desktop/src/renderer/src/components/EditorPanel/getEditorExtensions.ts:34-35`:

```typescript
import { CollapsibleHeading } from './extensions/CollapsibleHeading';
import { CollapseDecorations } from './extensions/CollapseDecorations';
```

Both extensions are registered in the editor configuration.

### Impact

- **If we skip CollapseDecorations**: Toggle buttons appear but do nothing (broken UX)
- **If we port CollapseDecorations**: More work, but feature parity with desktop
- **If we merge them**: Simpler architecture, but diverges from desktop pattern

### Recommendation

Ask user to choose approach before finalizing plan.

---

## Ordering Analysis

### Current Order

1. Export utilities ✅
2. Create CollapsibleHeading ✅
3. Integrate into editor ✅
4. Integration tests ✅
5. CI ✅
6. Rebuild bundle ✅
7. Manual testing ✅
8. Final verification ✅

### Concerns

**Late feedback on collapse functionality**: We don't test collapse behavior until Step 7 (manual testing). If CollapseDecorations is needed, we won't discover integration issues until very late.

**Suggested improvement**: Add Step 2b for CollapseDecorations (if porting both), with tests that verify collapse actually hides content.

---

## Feedback Loop

### Current State

- Unit tests in Step 2 test heading IDs and attributes ✅
- Integration tests in Step 4 test scroll functionality ✅
- Manual tests in Step 7 test collapse UI ⚠️

### Issue

The **collapse feature** (which user agreed to include) isn't testable until Step 7. This is late to discover issues.

### Recommendation

Add automated tests for collapse behavior in Step 2 or 3:

- Test that toggling `collapsed` attribute triggers decoration updates
- Test that content under collapsed headings gets `.collapsed-content` class
- Test keyboard shortcuts toggle collapse state

This gives earlier feedback if the collapse feature isn't working.

---

## Debug Tools

### Current State

Plan doesn't explicitly mention debug tools.

### Recommendation

Consider adding debug helpers:

- Console logging for heading ID assignment (appendTransaction plugin)
- Visual indicator in dev mode showing which headings have IDs
- Debug command to list all heading IDs in current document

Not critical, but helpful if issues arise.

---

## Missing Items

### 1. CollapseDecorations Extension (CRITICAL)

As detailed above - this is a critical gap.

### 2. CSS Styles

Plan mentions "Add CSS for toggle button touch targets" in Step 3, but doesn't specify:

- `.heading-wrapper` styles
- `.heading-collapse-toggle` styles
- `.collapsed-content` styles (if using CollapseDecorations)
- Touch-optimized sizing (48x48px minimum)
- Active/pressed states for touch feedback

Desktop styles are in `tipTapEditorStyles.ts:752-798`. We need iOS-equivalent styles.

**Recommendation**: Add explicit sub-task in Step 3 to define all required CSS with touch optimizations.

### 3. Test for Content Hiding

If we include collapse feature, we need tests that verify content is actually hidden when collapsed. Current plan tests toggle functionality but not visual hiding.

### 4. Bundle Size Verification

Step 6 mentions "verify bundle size increase is reasonable" but doesn't define "reasonable" or what to do if it's too large.

**Recommendation**: Define threshold (e.g., "< 5KB increase acceptable") and fallback plan if exceeded.

---

## Risk Assessment

### High Risk: Two-Extension Architecture

**Risk**: Desktop uses two extensions. If we only port one, collapse won't work.
**Mitigation**: Clarify architecture before implementation (QUESTIONS-PLAN-1.md).
**Status**: 🔴 Unmitigated

### Medium Risk: Touch Target Size

**Risk**: 48x48px toggle might feel too large or interfere with text.
**Mitigation**: Plan includes manual testing in Step 7.
**Status**: 🟡 Addressed but late

### Medium Risk: Performance on iOS

**Risk**: ProseMirror decorations (CollapseDecorations) might be slower on iOS devices.
**Mitigation**: None currently planned.
**Recommendation**: Add performance testing in Step 4 or 7 (measure decoration calculation time).
**Status**: 🔴 Unmitigated

### Low Risk: Keyboard Shortcuts on iOS

**Risk**: Keyboard shortcuts might conflict with iOS system shortcuts.
**Mitigation**: User confirmed "keep them" - useful for external keyboards.
**Status**: 🟢 Addressed

### Low Risk: Heading ID Migration

**Risk**: Existing notes might have headings without IDs.
**Mitigation**: Auto-assignment via appendTransaction (same as desktop).
**Status**: 🟢 Addressed

---

## Additional Concerns

### 1. Desktop Code Patterns

Plan says "Copy CollapsibleHeading from desktop as base" but desktop code might have desktop-specific dependencies:

- Electron APIs
- Desktop-only utilities
- React/Vue component patterns

**Recommendation**: In Step 2, explicitly note to strip desktop-specific code and adapt for iOS web context.

### 2. Extension Registration Order

Desktop registers extensions in specific order. Does order matter for CollapsibleHeading/CollapseDecorations?

**Recommendation**: Check desktop `getEditorExtensions.ts` for order and document in plan if critical.

### 3. CSS-in-JS vs Inline Styles

Desktop uses CSS-in-JS (tipTapEditorStyles.ts). iOS editor might use different styling approach.

**Recommendation**: Clarify where/how to add CSS in Step 3. Check how ios-editor.ts currently handles styles.

---

## Summary

### Must Address Before Implementation

1. **🔴 CRITICAL**: Clarify if we need CollapseDecorations extension
2. **🔴 HIGH**: Define CSS requirements and location for all styles
3. **🟡 MEDIUM**: Add earlier testing for collapse behavior (if including)

### Should Address

4. **🟡 MEDIUM**: Define bundle size threshold and fallback
5. **🟡 MEDIUM**: Consider performance testing for decorations
6. **🟢 LOW**: Document desktop-specific code to strip

### Optional Improvements

7. Debug tools for heading ID assignment
8. Visual indicators in dev mode
9. Performance benchmarking

---

## Next Steps

1. Create QUESTIONS-PLAN-1.md to ask user about CollapseDecorations approach
2. Based on answer, update PLAN.md to include:
   - Step 2a: CollapsibleHeading
   - Step 2b: CollapseDecorations (if needed)
   - Detailed CSS requirements in Step 3
   - Earlier collapse behavior tests (if including collapse)
3. Proceed to Phase 4: Implementation
