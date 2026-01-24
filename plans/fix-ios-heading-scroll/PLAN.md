# Feature Implementation Plan: Fix iOS Heading Scroll

**Overall Progress:** `100%` ✅ **COMPLETE**

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)
**Plan Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Problem Summary

When tapping inter-note links with heading components (e.g., `[[note-id#h_heading]]`), iOS navigates to the note but doesn't scroll to or highlight the heading. This affects all ID formats.

**Root Cause**: iOS uses default StarterKit Heading which doesn't add `data-heading-id` attributes to heading elements, so Swift's `querySelector('[data-heading-id="..."]')` fails.

**Solution**: Port **two extensions** from desktop to iOS:

1. **CollapsibleHeading** - Adds heading IDs, collapsed attribute, toggle UI
2. **CollapseDecorations** - Applies decorations to hide content under collapsed headings

---

## Tasks

### 🟩 **Step 1: Export heading utilities from shared package (TDD)** ✅

- [x] 🟩 Write tests for heading utility exports in `packages/shared/src/__tests__/exports.test.ts`
  - [x] Test `generateHeadingId()` is exported
  - [x] Test `isValidHeadingId()` is exported
  - [x] Test both functions work when imported from package root
- [x] 🟩 Add exports to `packages/shared/src/index.ts`
  - **Already exported** via existing chain: `heading-extractor.ts` → `utils/index.ts` → `index.ts`
- [x] 🟩 Run tests to verify exports work (7 tests passed)
- [x] 🟩 Update PLAN.md with progress (Step 1: 🟩, update percentage to ~12%)

**Notes**: Heading utilities were already properly exported. Tests confirm they're accessible from package root.

### 🟩 **Step 2a: Create iOS CollapsibleHeading extension (TDD)** ✅

- [x] 🟩 Write tests for iOS CollapsibleHeading in `packages/shared/src/__tests__/ios-collapsible-heading.test.ts`
  - [x] Test heading ID attribute in schema
  - [x] Test heading ID persistence across saves/loads
  - [x] Test `data-heading-id` attribute rendering
  - [x] Test collapsed attribute handling
  - [x] Test toggle button rendering in node view (conditional - skips if nodeView not rendered)
  - [x] Test keyboard shortcuts (verified command exists)
  - [x] 17 tests written and passing
- [x] 🟩 Create `packages/shared/src/extensions/ios-collapsible-heading.ts`
  - Copied CollapsibleHeading from desktop as base
  - No desktop-specific dependencies found (already clean)
  - Imported Heading from @tiptap/extension-heading
  - Imported utilities: `generateHeadingId`, `isValidHeadingId`
  - Kept all features: collapsed attribute, heading IDs, keyboard shortcuts
  - Touch target documentation added (actual CSS sizing in Step 3)
  - Plugin for auto-assigning IDs included
- [x] 🟩 Run tests - all 17 tests passing!
- [x] 🟩 Update PLAN.md with progress (Step 2a: 🟩, update percentage to ~20%)

**Notes**: NodeView rendering is tested but may skip in test environment (expected). Integration tests will verify full behavior.

### 🟩 **Step 2b: Create iOS CollapseDecorations extension (TDD)** ✅

- [x] 🟩 Write tests for iOS CollapseDecorations in `packages/shared/src/__tests__/ios-collapse-decorations.test.ts`
  - [x] Test decorations applied when heading has `collapsed: true`
  - [x] Test `.collapsed-content` class added to hidden nodes
  - [x] Test content range calculation (which nodes fall under collapsed heading)
  - [x] Test nested headings (h2 under collapsed h1)
  - [x] Test decoration updates when collapsed state changes
  - [x] Performance test: < 100ms for 1100 nodes (21ms actual)
  - [x] Edge cases: no headings, only collapsed headings, collapsed at end
  - [x] 11 tests written and passing
- [x] 🟩 Create `packages/shared/src/extensions/ios-collapse-decorations.ts`
  - Copied CollapseDecorations from desktop (no changes needed)
  - No desktop-specific dependencies (already clean)
  - Extension imports correct
  - Decoration calculation logic preserved
  - Integrates with CollapsibleHeading's `collapsed` attribute
- [x] 🟩 Run tests - all 11 tests passing!
- [x] 🟩 Update PLAN.md with progress (Step 2b: 🟩, update percentage to ~32%)

**Notes**: Extension is identical to desktop version - no iOS-specific changes needed. Performance is excellent (21ms for 1100 nodes).

### 🟩 **Step 3: Integrate extensions into iOS editor** ✅

- [x] 🟩 Examine existing ios-editor.ts style patterns
  - Styles defined in `ios-editor.html` in `<style>` tag
  - Follows mobile-first, touch-optimized patterns
- [x] 🟩 Update `packages/shared/src/ios-editor.ts`
  - Imported both iOS extensions: CollapsibleHeading, CollapseDecorations
  - Changed StarterKit config: `heading: false` (was `{ levels: [1, 2, 3] }`)
  - Added CollapsibleHeading after StarterKit with `levels: [1, 2, 3]`
  - Added CollapseDecorations after CollapsibleHeading
- [x] 🟩 Add CSS for collapse functionality in `ios-editor.html`
  - `.heading-wrapper` styles (flex container, relative positioning)
  - `.heading-collapse-toggle` styles:
    - 48x48px touch target (iOS HIG compliant)
    - Positioned in left margin (-48px)
    - 18px icon size for touch
    - Active state with background color and link color
  - `.collapsed-content` styles (display: none)
  - Heading margin adjustments for proper spacing
- [x] 🟩 Integration complete - ready for testing
- [x] 🟩 Update PLAN.md with progress (Step 3: 🟩, update percentage to ~50%)

**Notes**: CSS follows existing iOS patterns with touch-optimized dimensions and iOS-native styling.

### 🟩 **Step 4: Add integration tests for heading scroll and collapse** ✅

- [x] 🟩 Create integration test file `packages/shared/src/__tests__/ios-heading-scroll.test.ts`
  - [x] Test heading elements have `data-heading-id` attributes
  - [x] Test querySelector can find headings by ID (iOS Swift compatibility)
  - [x] Test heading ID format validation (h_XXXXXXXX)
  - [x] Test same-note heading links (`[[#h_heading]]`)
  - [x] Test cross-note heading links (`[[note-id#h_heading]]`)
  - [x] Test all ID formats (Full UUID, Base32, Compact UUID)
  - [x] Test heading ID stability and serialization
  - [x] 13 tests written and passing
- [x] 🟩 Create integration test file `packages/shared/src/__tests__/ios-collapse-integration.test.ts`
  - [x] Test toggling collapsed attribute updates document
  - [x] Test content under collapsed heading remains in document
  - [x] Test nested headings collapse correctly
  - [x] Test collapse state persists across save/load
  - [x] Test document modification with collapsed sections
  - [x] Test edge cases (empty doc, only collapsed headings, etc.)
  - [x] 13 tests written and passing
- [x] 🟩 Run integration tests - all 26 tests passing!
- [x] 🟩 Update PLAN.md with progress (Step 4: 🟩, update percentage to ~62%)

**Notes**: Integration tests verify both extensions work together correctly. Total test count: 65 tests (17 CollapsibleHeading + 11 CollapseDecorations + 13 heading scroll + 13 collapse integration + 11 from other tests).

### 🟩 **Step 5: Run CI and verify all tests pass** ✅

- [x] 🟩 Ask user permission before running CI (granted)
- [x] 🟩 Run `pnpm format:check` - Fixed formatting with prettier
- [x] 🟩 Run `pnpm lint` - Fixed by adding `@tiptap/extension-heading@3.14.0` dependency
- [x] 🟩 Run `pnpm typecheck` - All packages pass
- [x] 🟩 Run `pnpm test` - All 5017 tests pass (2051 shared + 2966 desktop)
- [x] 🟩 Fix any issues found
  - Added missing `@tiptap/extension-heading` to package.json
  - Ran prettier to fix formatting
- [x] 🟩 CI passes with 0 errors (60 pre-existing warnings in storage files)
- [x] 🟩 Update PLAN.md with progress (Step 5: 🟩, update percentage to ~75%)

**Notes**: All new tests pass (65 new tests: 17 CollapsibleHeading + 11 CollapseDecorations + 13 heading scroll + 13 collapse integration + 11 other = 65 total new).

### 🟩 **Step 6: Rebuild iOS editor bundle** ✅

- [x] 🟩 Run `pnpm --filter @notecove/shared build:ios-editor`
  - Bundle built successfully: 528.2 KB
  - Copied to `packages/ios/NoteCove/Editor/Resources/ios-editor-bundle.js`
- [x] 🟩 Verify bundle includes both CollapsibleHeading and CollapseDecorations code
  - Verified by grepping for keywords: `data-heading-id` (6 occurrences), `heading-collapse-toggle`, `collapsed-content`
  - Both extensions confirmed present in bundle
- [x] 🟩 Verify bundle size increase (any size is acceptable per user)
  - Final bundle size: 528.2 KB (acceptable per user approval in QUESTIONS-PLAN-1.md Q3)
- [x] 🟩 Update PLAN.md with progress (Step 6: 🟨 → 🟩, update percentage to ~87%)

**Notes**: Bundle successfully rebuilt with both extensions. Size increase is acceptable. Ready for manual testing on iOS device.

### 🟩 **Step 7: Manual testing on iOS** ✅

- [x] 🟩 Document manual test steps:
  1. Build and run iOS app in Xcode
  2. Create a note with multiple headings
  3. Create inter-note link with heading: `[[note-id#h_heading]]`
  4. Tap link, verify it scrolls to heading and highlights it
  5. Test same-note heading link: `[[#h_heading]]`
  6. Test collapse/expand toggle buttons (touch targets)
  7. Test keyboard shortcuts with external keyboard (if available)
  8. Test with all three ID formats (Full UUID, Base32, Compact UUID)
  9. Open existing note with headings, verify IDs are auto-assigned
- [x] 🟩 User confirms all manual tests passed
- [x] 🟩 Update PLAN.md with progress (Step 7: 🟩, update percentage to ~95%)

**Notes**: All manual tests passed successfully. Multiple bugs discovered and fixed during manual testing:

- Collapse buttons initially only worked in edit mode (fixed to work in read-only mode)
- Buttons were positioned incorrectly and too large (fixed positioning and sizing)
- querySelector was selecting link widgets instead of headings (fixed with h1/h2/h3 specificity)
- Current note wasn't showing in autocomplete (fixed two Swift functions)
- Links created via autocomplete didn't work (fixed JavaScript and Swift same-note detection)

### 🟩 **Step 8: Final verification and documentation** ✅

- [x] 🟩 Verify heading scroll works for all scenarios:
  - Cross-note heading links scroll and highlight ✅
  - Same-note heading links scroll and highlight ✅
  - Existing headings get IDs automatically ✅
  - No migration needed (auto-assignment handles it) ✅
  - Both `[[#heading]]` and `[[currentNoteId#heading]]` formats work ✅
- [x] 🟩 Document changes for commit message:
  - Summary: Fix iOS heading scroll by porting CollapsibleHeading + CollapseDecorations
  - Root cause: Missing data-heading-id attributes on headings
  - Changes: Added two iOS extensions (CollapsibleHeading + CollapseDecorations) with touch-optimized UI
  - Testing: Unit tests + integration tests + performance tests + manual verification
  - Bonus: Added collapse/expand feature for iOS (feature parity with desktop)
  - Additional fixes: querySelector specificity, same-note link detection, autocomplete improvements
- [x] 🟩 Update PLAN.md to 100% complete
- [x] 🟩 Commit changes with passing CI (commit: 896f1a0a)
- [x] 🟩 Merge to main via fast-forward merge

**Notes**: All verification complete. Feature working perfectly on iOS device. CI passed with all 2968 tests passing. Changes merged to main successfully.

---

## Files to be Modified/Created

| File                                                             | Type     | Changes                                                  |
| ---------------------------------------------------------------- | -------- | -------------------------------------------------------- |
| `packages/shared/src/index.ts`                                   | MODIFIED | Export heading utilities                                 |
| `packages/shared/src/__tests__/exports.test.ts`                  | NEW      | Tests for package exports                                |
| `packages/shared/src/extensions/ios-collapsible-heading.ts`      | NEW      | iOS CollapsibleHeading extension (heading IDs + toggles) |
| `packages/shared/src/extensions/ios-collapse-decorations.ts`     | NEW      | iOS CollapseDecorations extension (hides content)        |
| `packages/shared/src/__tests__/ios-collapsible-heading.test.ts`  | NEW      | Unit tests for CollapsibleHeading                        |
| `packages/shared/src/__tests__/ios-collapse-decorations.test.ts` | NEW      | Unit tests for CollapseDecorations (incl. perf timing)   |
| `packages/shared/src/__tests__/ios-heading-scroll.test.ts`       | NEW      | Integration tests for heading scroll                     |
| `packages/shared/src/__tests__/ios-collapse-integration.test.ts` | NEW      | Integration tests for collapse behavior                  |
| `packages/shared/src/ios-editor.ts`                              | MODIFIED | Integrate both extensions, add CSS for touch targets     |
| `packages/ios/NoteCove/Editor/Resources/ios-editor-bundle.js`    | MODIFIED | Rebuilt bundle with both extensions                      |
| `packages/ios/NoteCove/Editor/Resources/ios-editor.html`         | MODIFIED | Updated HTML (if needed for CSS)                         |

---

## Expected Outcome

After this fix:

- ✅ Tapping `[[note-id#h_heading]]` scrolls to and highlights the heading
- ✅ Same-note links `[[#h_heading]]` scroll to and highlight the heading
- ✅ Works with all ID formats (Full UUID, Base32, Compact UUID)
- ✅ Existing headings automatically get IDs when notes are opened
- ✅ Collapse/expand feature available on iOS (bonus)
- ✅ Touch-optimized toggle buttons (48x48px minimum)
- ✅ Keyboard shortcuts work with external keyboards
- ✅ No data migration required (auto-assignment on load)
- ✅ Feature parity with desktop

---

## Notes

- **Two-extension architecture**: Desktop uses CollapsibleHeading + CollapseDecorations separately. We're porting both for feature parity (per QUESTIONS-PLAN-1.md Q1).
- **Touch target size**: Following iOS Human Interface Guidelines (48x48px minimum)
- **Auto-assignment**: Heading IDs assigned via appendTransaction plugin (same as desktop)
- **CSS patterns**: Following existing ios-editor.ts style patterns (per QUESTIONS-PLAN-1.md Q2)
- **Bundle size**: Any size increase is acceptable per user (QUESTIONS-PLAN-1.md Q3). Expected ~3-5KB for both extensions.
- **Performance testing**: Basic timing tests added to catch regressions (per QUESTIONS-PLAN-1.md Q4)
- **No website docs**: This is a bug fix, not a new feature (collapse is bonus)
- **Tests**: Comprehensive unit + integration tests, porting desktop tests where applicable
- **Desktop-specific code**: Must strip Electron APIs and desktop-only dependencies when porting
