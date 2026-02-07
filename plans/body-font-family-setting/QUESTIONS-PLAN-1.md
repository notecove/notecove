# Plan Critique

## Issues Found

### 1. Missing: Multi-window Sync Infrastructure

**Problem**: The current plan follows the CheckboxSettingsContext pattern, but that pattern has issues. Looking at `handleSetTheme` in misc-handlers.ts, the theme uses a cleaner pattern: a dedicated IPC handler that saves AND broadcasts in one call.

**Fix**: Add a dedicated `font:set` IPC handler (like `theme:set`) that:

1. Saves to database
2. Broadcasts to all windows

### 2. Missing: Preload API

**Problem**: Need to expose font settings to renderer via preload.

**Fix**: Add to plan:

- Create `font-settings-api.ts` in preload (like `theme-api.ts`)
- Export via preload/index.ts
- Update `electron.d.ts` type definitions

### 3. Missing: IPC Handler Registration

**Problem**: Plan doesn't mention registering the font handler in misc-handlers.ts.

**Fix**: Add step to register `font:set` handler in `registerMiscHandlers()`.

### 4. Ordering: Feedback Loop

**Current order**: Shared infra → E2E test → Desktop impl → iOS impl

**Issue**: E2E test will be complex to write before knowing exact UI structure.

**Recommendation**: Keep TDD order but write a minimal E2E test that can be expanded as implementation progresses.

### 5. Missing: Editor Integration

**Problem**: Plan says "pass font family to TipTapEditor styles" but doesn't detail how.

The editor currently uses `getTipTapEditorStyles(theme, { strikethroughEnabled })`. Need to:

1. Add fontFamily to options
2. Apply to `.ProseMirror` CSS
3. Ensure code blocks are excluded

## Design Compliance Check

### Checked Documents

| Document                        | Status       | Notes                                    |
| ------------------------------- | ------------ | ---------------------------------------- |
| `schema.ts` - AppStateKey       | ✅ Compliant | Plan correctly adds `BodyFontFamily` key |
| CheckboxSettingsContext pattern | ⚠️ Improved  | Using theme pattern instead (cleaner)    |
| tipTapEditorStyles              | ✅ Compliant | Plan accounts for code block exclusion   |

### Architectural Decisions

- Using `theme:set` pattern (dedicated handler with broadcast) rather than checkbox pattern (appState.set only)
- This is better because font changes should sync across windows immediately

## Updated Plan Items Needed

Add these steps:

1. **Step 4.5: Create preload API for font settings**
   - Create `packages/desktop/src/preload/api/font-settings-api.ts`
   - Add to preload/index.ts exports
   - Update electron.d.ts types

2. **Step 4.6: Add font:set IPC handler**
   - Add `handleSetFont` to misc-handlers.ts
   - Register in `registerMiscHandlers()`
   - Unregister in `unregisterMiscHandlers()`

3. **Simplify FontSettingsContext** - Can be simpler than checkbox context since we use dedicated IPC

## No Additional Questions

The plan is sound with these additions. Ready to update PLAN.md and proceed.
