# Questions - Fix iOS Double Terms and Conditions

## Relevant Design Documents

None of the existing ADRs are directly relevant to this bug (it's a UI flow issue in the iOS app, not storage/sync/IPC related).

## Root Cause Analysis

On a fresh install, the user sees the T&C screen **twice** because:

1. `AppState.init()` detects no stored legal acceptance → sets `needsLegalAcceptance = true`
2. `ContentView` checks `needsLegalAcceptance` **before** `!hasCompletedOnboarding`
3. Shows `StandaloneLegalAcceptanceView` (designed for existing users who need to re-accept updated terms)
4. After user accepts, `needsLegalAcceptance` becomes `false`, but `hasCompletedOnboarding` is still `false`
5. `OnboardingView` starts at `.legalAcceptance` step → shows `LegalAcceptanceView` again

The two views look different because they are completely separate SwiftUI views:

- `LegalAcceptanceView` (used in onboarding): has doc.text icon, `.title` font, background box around summary, custom link buttons
- `LegalAcceptanceContentView` (used in standalone): `.largeTitle` font, no icon, no background box, different link styling

## Proposed Fix

The priority check in `ContentView` should be smarter: if the user hasn't completed onboarding, let the onboarding flow handle legal acceptance (it already has a `.legalAcceptance` step). The `StandaloneLegalAcceptanceView` should only appear for users who **have** completed onboarding but need to re-accept.

This means changing `ContentView`'s conditional from:

```swift
if appState.needsLegalAcceptance {
    StandaloneLegalAcceptanceView()
} else if !appState.hasCompletedOnboarding {
    OnboardingView()
}
```

To:

```swift
if appState.needsLegalAcceptance && appState.hasCompletedOnboarding {
    StandaloneLegalAcceptanceView()
} else if !appState.hasCompletedOnboarding {
    OnboardingView()
}
```

Additionally, the two views should be unified so they look the same. Currently there are 3 "legal" view structures and they should be consolidated.

## Questions

1. **Should we unify the two legal views into one?** The onboarding `LegalAcceptanceView` and the standalone `LegalAcceptanceContentView` have different layouts/styling. Should we consolidate to a single view used in both contexts, or just fix the double-showing and leave the visual difference for when they're legitimately shown in different contexts?

2. **Which visual style should win?** If we consolidate:
   - `LegalAcceptanceView` style (onboarding): has doc.text icon, `.title` font, background box, custom link buttons
   - `LegalAcceptanceContentView` style (standalone): `.largeTitle` font, no icon, no background box, HStack link buttons with systemGray6

## Website Documentation Check

This is a bug fix, not a new feature. No website documentation changes needed.
