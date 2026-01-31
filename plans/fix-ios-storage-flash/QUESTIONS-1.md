# Questions - Phase 1

## Relevant Design Documents

None. This is an iOS-specific UI/lifecycle bug fix that doesn't relate to:

- Storage format or CRDT operations (ADR/storage/)
- Cross-SD operations (ADR/architecture/)
- IPC protocol (ADR/integration/)

## Implementation Questions

### 1. State Management Approach

**Context:** The current implementation sets `hasAccess = false` in `releaseAccess()` when the app backgrounds, which triggers immediate UI updates showing the error screen.

**Proposed solution:** Keep `hasAccess = true` while backgrounded (since access will be immediately resumed), and only set it to `false` if `resumeAccess()` actually fails.

**Question:** Should we introduce a new state variable (like `isBackgrounded`) to track this explicitly, or is it sufficient to simply not update `hasAccess` during backgrounding and only update it based on the actual result of `resumeAccess()`?

**My recommendation:** Don't add a new state variable - just rely on the actual success/failure of `resumeAccess()`. This is simpler and the logical state is: "we had access before backgrounding, we'll have it again when we resume, unless resume fails."

agree

### 2. Error Handling Edge Case

**Context:** If `resumeAccess()` fails (returns `resumedAny = false`), it currently sets `hasAccess = false` and `accessError = .accessDenied`.

**Question:** Is `.accessDenied` the right error type when resume fails? Or should we distinguish between:

- Initial access denied (user never granted permission)
- Resume failed (permission was revoked while backgrounded, or bookmarks became invalid)

**My recommendation:** Keep the current error type (`.accessDenied`) for now since both scenarios require the same user action (re-select folder). We can enhance error messaging later if needed.

agree

### 3. ActivityMonitor Behavior

**Context:** Currently `releaseAccess()` calls `ActivityMonitor.shared.stopPolling()` and `resumeAccess()` reconfigures and restarts it.

**Question:** Should we keep this behavior, or should we keep the ActivityMonitor running while backgrounded?

**My recommendation:** Keep the current behavior (stop when backgrounded) since:

- iOS may suspend background processes anyway
- This conserves battery
- The monitor is quickly restarted on resume

agree

### 4. Testing Strategy

**Context:** The issue involves iOS lifecycle events (background/foreground) which are traditionally hard to unit test.

**Question:** What level of testing is appropriate?

- Unit tests that mock the lifecycle events?
- UI tests that background/foreground the app?
- Manual testing only?

**My recommendation:** Manual testing + inspection of the code change, since:

- The fix is simple (don't update `hasAccess` on background)
- Mocking SwiftUI lifecycle is complex
- This is a visual bug (flashing UI) best verified manually

agree

### 5. Logging

**Question:** Should we add logging to help diagnose similar issues in the future? For example:

- Log when `releaseAccess()` is called
- Log when `resumeAccess()` is called and whether it succeeded
- Log the state transitions of `hasAccess`

**My recommendation:** Add minimal logging (already exists via NSLog) to help diagnose future issues. This is helpful since users report "weird behavior when backgrounding."

agree

## Clarifications Needed

1. **Scope confirmation:** This fix should only modify `StorageDirectoryManager.swift` (specifically the `releaseAccess()` method), correct? No changes needed to `NoteCoveApp.swift` or `ContentView.swift`?

2. **Behavior verification:** After the fix, the expected behavior is:
   - User backgrounds app → Security resources released, but `hasAccess` stays `true`
   - User foregrounds app → `resumeAccess()` runs
   - If resume succeeds → `hasAccess` stays `true`, no UI flash
   - If resume fails → `hasAccess` becomes `false`, error screen shown (legitimate error)

   Is this correct?

3. **Website documentation:** Since this is a bug fix with no user-facing feature changes, no website documentation updates are needed, correct?
