# Verification Strategy

## Automated Testing

| Strategy          | Tests                     | Status   |
| ----------------- | ------------------------- | -------- |
| iOS Build         | `xcodebuild build` passes | 🟥 To Do |
| Desktop Typecheck | `pnpm typecheck` passes   | 🟥 To Do |
| Desktop Tests     | `pnpm test` passes        | 🟥 To Do |

## Manual Verification

| Check                               | Why Manual?                               | Status   |
| ----------------------------------- | ----------------------------------------- | -------- |
| Smart folders appear in iOS sidebar | Requires running iOS app with synced data | 🟥 To Do |
| Tapping smart folder shows results  | Requires running iOS app with synced data | 🟥 To Do |

## Verification Checklist

- [ ] iOS build passes
- [ ] Desktop CI passes (format, lint, typecheck, test)
- [ ] User has verified the feature works as expected
