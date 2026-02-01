# Fix iOS Double Terms and Conditions

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

## Summary

On fresh install, the T&C screen shows twice with different layouts. Fix: (1) only show `StandaloneLegalAcceptanceView` for existing users who need to re-accept updated terms, (2) consolidate to a single legal view using the `LegalAcceptanceContentView` style (`.largeTitle`, no icon, no background box).

## Plan Critique Notes

- **Decline handling:** `LegalAcceptanceView` has a built-in decline alert; `LegalAcceptanceContentView` delegates decline to the parent. When switching OnboardingView to use `LegalAcceptanceContentView`, we must add decline alert handling in OnboardingView (same pattern as `StandaloneLegalAcceptanceView`).
- **Test approach:** `--reset-state` skips the legal version check, so UI tests can't reproduce this bug. Unit test on `AppState` fresh-install state is the practical approach.
- **Docs:** `iOS-LEGAL-SETUP.md` references `LegalAcceptanceView.swift` and needs updating.

## Tasks

- [x] 🟩 **Step 1: Write unit test for AppState fresh-install state**
  - [x] 🟩 Added 3 tests: testFreshInstallState, testExistingUserTermsChangedState, testExistingUserCurrentTermsState
  - [x] 🟩 Tests pass — they validate AppState correctly sets needsLegalAcceptance/hasCompletedOnboarding for each scenario

- [x] 🟩 **Step 2: Fix the ContentView conditional to prevent double-showing**
  - [x] 🟩 Changed `if appState.needsLegalAcceptance` to `if appState.needsLegalAcceptance && appState.hasCompletedOnboarding`

- [x] 🟩 **Step 3: Consolidate legal views — make onboarding use `LegalAcceptanceContentView`**
  - [x] 🟩 Updated `OnboardingView.swift` to use `LegalAcceptanceContentView`
  - [x] 🟩 Added decline alert handling to OnboardingView's legal step
  - [x] 🟩 Deleted `LegalAcceptanceView.swift`
  - [x] 🟩 Removed `LegalAcceptanceView.swift` from Xcode project file (4 references)
  - [x] 🟩 Updated `iOS-LEGAL-SETUP.md`
  - [x] 🟩 Build succeeds

- [x] 🟩 **Step 4: Run targeted iOS tests and verify**
  - [x] 🟩 All relevant iOS unit tests pass
  - Note: FolderOperationsTests and TaskTrackingIntegrationTests have pre-existing failures (verified on main branch)

## Deferred Items

- None
