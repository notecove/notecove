# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                 | Status   |
| ---------- | ----------------------------------------------------- | -------- |
| XCTest     | `ImageSchemeHandlerTests` - verify bundle URL loading | 🟥 To Do |
| Unit Tests | Existing emoji loader tests should continue to pass   | 🟥 To Do |

## Manual Verification

| Check                                  | Why Manual?                                                | Status   |
| -------------------------------------- | ---------------------------------------------------------- | -------- |
| Visual check of blob emojis in iOS app | Requires running on device/simulator with full app context | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual check: blob emojis render visually in iOS app
- [ ] User has verified the feature works as expected
