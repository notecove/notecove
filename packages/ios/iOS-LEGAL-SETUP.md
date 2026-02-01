# iOS Legal Acceptance Setup

This document explains the manual steps needed to complete the iOS legal acceptance integration.

## Files Created

The following Swift files have been created and need to be added to the Xcode project:

### 1. Legal Configuration

- **Location**: `packages/ios/NoteCove/Constants/LegalConfig.swift`
- **Purpose**: Provides UserDefaults keys, production URLs to legal documents, debug logging, and LegalAcceptanceManager
- **Add to target**: NoteCove

### 2. Legal Acceptance Views

- **Location**: `packages/ios/NoteCove/Views/StandaloneLegalAcceptanceView.swift`
- **Purpose**: Contains `StandaloneLegalAcceptanceView` (shown to existing users when terms change) and `LegalAcceptanceContentView` (reusable legal content used by both onboarding and standalone flows)
- **Add to target**: NoteCove

## Files Modified

The following files were modified and should already be in the Xcode project:

1. `packages/ios/NoteCove/Views/OnboardingView.swift`
   - Added `.legalAcceptance` step to `OnboardingStep` enum
   - Changed initial step from `.welcome` to `.legalAcceptance`
   - Added `legalAcceptanceView` property

2. `packages/ios/NoteCove/App/NoteCoveApp.swift`
   - Added legal version check in `AppState.init()`
   - Resets onboarding if legal version changes

## Adding Files to Xcode Project

1. Open `packages/ios/NoteCove.xcodeproj` in Xcode
2. Right-click on the `Constants` group
3. Select "Add Files to 'NoteCove'..."
4. Navigate to and select `LegalConfig.swift`
5. Ensure "Copy items if needed" is **unchecked** (file is already in correct location)
6. Ensure "NoteCove" target is **checked**
7. Click "Add"

8. Repeat for the `Views` group and `StandaloneLegalAcceptanceView.swift`

## Adding legal-version.json to iOS Bundle

The iOS app needs access to the `legal-version.json` file from the repo root:

1. In Xcode, select the NoteCove project in the navigator
2. Select the NoteCove target
3. Go to "Build Phases" tab
4. Expand "Copy Bundle Resources"
5. Click the "+" button
6. Click "Add Other..."
7. Navigate to the repo root and select `legal-version.json`
8. Ensure "Copy items if needed" is **unchecked**
9. Click "Add"

This will include the legal version file in the app bundle so `LegalVersionManager` can read it.

## Build and Test

After adding the files:

1. Build the project (Cmd+B) to verify there are no compilation errors
2. Run the app in the simulator or on a device
3. On first launch, you should see the legal acceptance screen
4. Test the "Accept" button - should proceed to welcome screen
5. Test the "Decline" button - should show alert and stay on legal screen
6. Test the links to Terms and Privacy - should open in Safari

## Testing Version Changes

To test that version changes trigger re-acceptance:

1. Accept the terms and complete onboarding
2. Close the app
3. Edit `legal-version.json` and change version from "1.0.0" to "1.0.1"
4. Rebuild and run the app
5. You should see the legal acceptance screen again

## Deferred: Settings Integration

Task 4.6 (Settings entries for terms access) is deferred because the iOS app doesn't yet have a Settings UI. When Settings is implemented, add links to Terms and Privacy using:

```swift
let urls = LegalURLs.current()
// Link to urls.termsOfService and urls.privacyPolicy
```

## Debug Logging

The legal acceptance flow includes debug logging via the `logLegal()` function. When running in debug mode, you'll see log output like:

```
[Legal 2026-01-18T12:34:56Z] Checking legal acceptance ["currentVersion": "1.0.0", "acceptedVersion": "none"]
[Legal 2026-01-18T12:34:57Z] User accepted legal terms
[Legal 2026-01-18T12:34:57Z] Storing legal acceptance ["version": "1.0.0"]
```

These logs help debug issues during development and testing.
