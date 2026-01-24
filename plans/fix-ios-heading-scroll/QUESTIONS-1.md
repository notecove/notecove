# Questions - Phase 1

## Context Summary

I've analyzed the codebase and understand the issue:

**Problem**: iOS headings don't have `data-heading-id` attributes, so the Swift scroll code fails to find them.

**Solution**: Port CollapsibleHeading extension from desktop to iOS.

**Desktop Implementation**:

- Location: `packages/desktop/src/renderer/src/components/EditorPanel/extensions/CollapsibleHeading.ts`
- Features: Collapse/expand functionality + heading IDs for anchor navigation
- Uses `generateHeadingId()` and `isValidHeadingId()` from shared utilities

**iOS Current State**:

- Uses StarterKit default Heading (no heading IDs)
- Configured at `ios-editor.ts:2410-2411` with `heading: { levels: [1, 2, 3] }`

## Questions

### Q1: Collapse Feature on iOS

The desktop CollapsibleHeading extension includes both:

1. **Heading IDs** (needed for scrolling)
2. **Collapse/expand functionality** (bonus feature)

**Should I port the full CollapsibleHeading with collapse feature to iOS, or create a minimal version with just heading IDs?**

**Recommendation**: Port the full CollapsibleHeading for consistency and feature parity, but I need your decision.

**Considerations**:

- **Full port**:
  - ✅ Feature parity with desktop
  - ✅ Reuses proven code
  - ✅ Future-proof (headings already have IDs for TOC, outline views)
  - ⚠️ Adds collapse UI that users might not expect on iOS
  - ⚠️ Needs to handle touch gestures (tap vs drag)

- **Minimal (IDs only)**:
  - ✅ Smaller change
  - ✅ Just fixes the scroll issue
  - ❌ Need to strip out collapse-related code
  - ❌ Divergence from desktop implementation

port the full extension

### Q2: Export Heading Utilities

The heading utilities (`generateHeadingId`, `isValidHeadingId`) are in `packages/shared/src/utils/heading-extractor.ts` but not exported from the main package index (`packages/shared/src/index.ts`).

Desktop imports them with: `import { generateHeadingId, isValidHeadingId } from '@notecove/shared';`

This works because desktop can import directly from the shared package source. However, for iOS editor bundle (which is compiled), we should ensure these are properly exported.

**Should I add these to the main package exports in `index.ts`?**

**Recommendation**: Yes, add them to maintain proper module boundaries.

yes

### Q3: Keyboard Shortcuts on iOS

The desktop CollapsibleHeading includes keyboard shortcuts:

- `Mod-.` to toggle collapse at cursor
- `Mod-Shift-.` to collapse/expand all

These don't make sense on iOS (no keyboard in most cases, and touch-based interaction).

**Should I:**

1. Keep the shortcuts (they won't hurt, just won't be used)
2. Remove them for iOS-specific implementation
3. Make shortcuts conditional/configurable

**Recommendation**: Keep them - they're harmless and might be useful for external keyboard users.

keep them

### Q4: Toggle Button Rendering

Desktop renders a collapse/expand toggle button (▸/▾) in the left margin using a custom `addNodeView()`.

For iOS:

- If we include collapse feature, we need the toggle button
- Touch targets should be larger on iOS than desktop
- Position might need adjustment for touch

**If we include collapse feature, should I:**

1. Keep the desktop toggle button implementation as-is
2. Adjust touch target size for iOS
3. Use iOS-native styling

**Recommendation**: Keep as-is initially (desktop implementation works), can adjust styling later if needed.

adjust touch target size

### Q5: Testing Strategy

**Should I:**

1. Add unit tests for heading ID generation/assignment
2. Add integration tests for scroll functionality
3. Just rely on manual testing
4. Port existing desktop heading tests

**Recommendation**: Add unit tests for ID assignment (TDD), manual test scroll functionality since it involves Swift integration.

add unit and integration tests. Port tests where it make sense

### Q6: Existing Headings

Existing notes in the iOS app may have headings without IDs.

The desktop plugin automatically assigns IDs to headings that don't have them via `appendTransaction`.

**Should I:**

1. Use the same auto-assignment approach (IDs assigned on document load)
2. Add a migration to assign IDs to all existing headings
3. Just handle new headings going forward

**Recommendation**: Use auto-assignment (same as desktop) - IDs will be assigned when notes are opened/edited.

autoassign

### Q7: Website Documentation

This is a bug fix (heading scroll not working) rather than a new feature.

**Should I:**

1. Skip website documentation updates
2. Add note about heading IDs in iOS feature docs
3. Document collapse feature if we include it

**Recommendation**: Skip for now - this is fixing existing functionality. If we add collapse as a new feature, that could warrant documentation.

agree
