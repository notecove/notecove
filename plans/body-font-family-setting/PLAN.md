# Feature Implementation Plan: Body Font Family Setting

**Overall Progress:** `100%` ✅ COMPLETE

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Summary

Add the ability to choose the body font family of the editor:

- Desktop: Settings → Appearance tab
- iOS: Settings → Appearance section

## Decisions Made

1. **Font Options**: System fonts only (Option A)
   - System Default (current sans-serif stack)
   - Serif (Georgia-based stack)
   - Monospace (SF Mono/Consolas stack)

2. **Scope**: All editor content except code/pre blocks (Option B)

3. **Sync**: Local to each device, not synced (Option A)

4. **Default**: Current behavior (System Default)

5. **Architecture**: Use `theme:set` pattern (dedicated IPC handler with broadcast) for multi-window sync

## Design Compliance

| Document                  | Status | Notes                                  |
| ------------------------- | ------ | -------------------------------------- |
| `schema.ts` - AppStateKey | ✅     | Added `BodyFontFamily` key             |
| `theme:set` pattern       | ✅     | Following dedicated handler approach   |
| tipTapEditorStyles        | ✅     | Excluding code blocks from font change |

---

## Tasks

### Phase 1: Shared Infrastructure

- [x] 🟩 **Step 1: Add AppStateKey for font setting**
  - [x] 🟩 Add `BodyFontFamily = 'bodyFontFamily'` to AppStateKey enum in `packages/shared/src/database/schema.ts`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Define font family constants**
  - [x] 🟩 Create `packages/shared/src/constants/fonts.ts` with font family options and CSS stacks
  - [x] 🟩 Export types: `BodyFontFamily` type and `FONT_FAMILIES` constant
  - [x] 🟩 Add to shared package exports
  - [x] 🟩 Update PLAN.md

### Phase 2: Desktop Implementation

- [x] 🟩 **Step 3: Write failing E2E test for font setting**
  - [x] 🟩 Add test to `settings-medium-priority.spec.ts`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Create preload API for font settings**
  - [x] 🟩 Create `packages/desktop/src/preload/api/font-settings-api.ts`
  - [x] 🟩 Export from `packages/desktop/src/preload/index.ts`
  - [x] 🟩 Update `electron.d.ts` type definitions
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: Add font:set IPC handler**
  - [x] 🟩 Add `handleSetFont` function to `misc-handlers.ts`
  - [x] 🟩 Register `font:set` handler in `registerMiscHandlers()`
  - [x] 🟩 Add to `unregisterMiscHandlers()`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 6: Create FontSettingsContext**
  - [x] 🟩 Create `packages/desktop/src/renderer/src/contexts/FontSettingsContext.tsx`
  - [x] 🟩 Implement provider with IPC sync
  - [x] 🟩 Export sync getter `getBodyFontFamily()` for non-React code
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Update tipTapEditorStyles**
  - [x] 🟩 Add `fontFamily?: string` to `TipTapEditorStyleOptions` interface
  - [x] 🟩 Apply font-family to `.ProseMirror` selector
  - [x] 🟩 Code/pre blocks already keep monospace font via codeBlockTheme.ts
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Add font selector to AppearanceSettings**
  - [x] 🟩 Import font constants and useFontSettings hook
  - [x] 🟩 Add font family dropdown (MUI Select) after Dark Mode toggle
  - [x] 🟩 Wire up to context setter
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 9: Wire up FontSettingsContext in App.tsx**
  - [x] 🟩 Add FontSettingsProvider to provider hierarchy
  - [x] 🟩 Pass font family to editor styles in TipTapEditor
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 10: Verify E2E test passes**
  - [x] 🟩 Run E2E test to confirm font setting works end-to-end
  - [x] 🟩 Update PLAN.md

### Phase 3: iOS Implementation

- [x] 🟩 **Step 11: Define BodyFontFamily enum for iOS**
  - [x] 🟩 Add `BodyFontFamily` enum to `SettingsView.swift`
  - [x] 🟩 Include CSS font stacks as computed property
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 12: Add font picker UI to iOS settings**
  - [x] 🟩 Add `@AppStorage("bodyFontFamily")` property
  - [x] 🟩 Add Picker in Appearance section (after Theme picker)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 13: Update wrapWithStyles to use font setting**
  - [x] 🟩 Pass font setting to TipTapWebView
  - [x] 🟩 Inject font-family CSS into ios-editor.html via string replacement
  - [x] 🟩 Code blocks keep monospace font
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 14: Add XCTest for font setting**
  - [x] 🟩 Create test verifying font picker changes are persisted
  - [x] 🟩 Verify test passes
  - [x] 🟩 Update PLAN.md

### Phase 4: Finalization

- [x] 🟩 **Step 15: Run full CI and fix any issues**
  - [x] 🟩 Run format:check, lint, typecheck, test
  - [x] 🟩 Fix any issues found
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 16: Final verification**
  - [x] 🟩 Manual test on desktop (all 7 font options)
  - [x] 🟩 Manual test on iOS (all 7 font options)
  - [x] 🟩 Update PLAN.md with completion status

---

## Deferred Items

(Items moved here only with user approval)

- None

---

## Font Stacks Reference

| Option         | Value       | CSS Font Stack                                                      |
| -------------- | ----------- | ------------------------------------------------------------------- |
| System Default | `system`    | `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` |
| Serif          | `serif`     | `Georgia, 'Times New Roman', Times, serif`                          |
| Monospace      | `monospace` | `'SF Mono', Menlo, Monaco, Consolas, 'Liberation Mono', monospace`  |

---

## File Changes Summary

| File                                                                             | Change                              | Status  |
| -------------------------------------------------------------------------------- | ----------------------------------- | ------- |
| `packages/shared/src/database/schema.ts`                                         | Add `BodyFontFamily` to AppStateKey | ✅ Done |
| `packages/shared/src/constants/fonts.ts`                                         | New: font constants and types       | ✅ Done |
| `packages/shared/src/index.ts`                                                   | Export fonts module                 | ✅ Done |
| `packages/desktop/src/preload/api/font-settings-api.ts`                          | New: preload API                    | ✅ Done |
| `packages/desktop/src/preload/index.ts`                                          | Export font settings API            | ✅ Done |
| `packages/desktop/src/renderer/src/types/electron.d.ts`                          | Add fontSettings types              | ✅ Done |
| `packages/desktop/src/main/ipc/handlers/misc-handlers.ts`                        | Add font:set handler                | ✅ Done |
| `packages/desktop/src/renderer/src/contexts/FontSettingsContext.tsx`             | New: React context                  | ✅ Done |
| `packages/desktop/src/renderer/src/components/EditorPanel/tipTapEditorStyles.ts` | Add fontFamily option               | ✅ Done |
| `packages/desktop/src/renderer/src/components/Settings/AppearanceSettings.tsx`   | Add font selector UI                | ✅ Done |
| `packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx`      | Use font settings                   | ✅ Done |
| `packages/desktop/src/renderer/src/App.tsx`                                      | Add FontSettingsProvider            | ✅ Done |
| `packages/desktop/src/renderer/src/api/browser-stub.ts`                          | Add fontSettings stub               | ✅ Done |
| `packages/desktop/src/renderer/src/api/web-client.ts`                            | Add fontSettings stub               | ✅ Done |
| `packages/desktop/e2e/settings-medium-priority.spec.ts`                          | Add font setting E2E test           | ✅ Done |
| `packages/ios/NoteCove/Views/SettingsView.swift`                                 | Add BodyFontFamily enum and picker  | ✅ Done |
| `packages/ios/NoteCove/Views/NoteEditorView.swift`                               | Use font setting in TipTapWebView   | ✅ Done |
