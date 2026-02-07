# Verification Strategy

## Automated Testing

| Strategy            | Tests                                                             | Status   |
| ------------------- | ----------------------------------------------------------------- | -------- |
| E2E Tests (Desktop) | Settings test: change font, verify editor body text style changes | 🟩 Done  |
| XCTest (iOS)        | SettingsView: font picker persists selection                      | 🟩 Done  |

## Manual Verification

Only include items that CANNOT be automated. For each, explain why automation isn't feasible:

| Check                                 | Why Manual?                                                        | Status   |
| ------------------------------------- | ------------------------------------------------------------------ | -------- |
| Visual appearance of each font option | Subjective visual quality - need human judgment on readability     | 🟩 Done  |
| Cross-platform font rendering         | Fonts render differently per OS - need to verify on actual devices | 🟩 Done  |

## Verification Checklist

Before marking feature complete:

- [x] All automated tests pass
- [x] CI passes (format, lint, typecheck, test)
- [x] Manual checks completed (if any)
- [x] User has verified the feature works as expected

## Test Details

### Desktop E2E Test

Location: Add to existing settings test file (need to identify exact file)

Test scenario:

1. Open Settings dialog
2. Navigate to Appearance tab
3. Change font family from "System Default" to "Serif"
4. Verify editor body text has `font-family` containing "Georgia"
5. Change to "Monospace"
6. Verify editor body text has `font-family` containing "Menlo" or "SF Mono"
7. Reset to "System Default"
8. Verify editor returns to system font

### iOS XCTest

Location: New test file or add to existing settings tests

Test scenario:

1. Set font preference via @AppStorage
2. Verify preference persists after view reload
3. Test each font option value
