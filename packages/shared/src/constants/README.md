# Legal Version Constants

This directory contains utilities for managing legal terms version across desktop and iOS platforms.

## Overview

The legal terms version is stored in a single source of truth: `legal-version.json` at the repository root. Both desktop (TypeScript) and iOS (Swift) read from this file to determine the current legal terms version.

## File Structure

- `legal.ts` - TypeScript utilities for desktop app
- `__tests__/legal.test.ts` - Tests for TypeScript utilities
- `../../ios/NoteCove/Constants/LegalConstants.swift` - Swift utilities for iOS app

## How It Works

### Single Source of Truth

The `legal-version.json` file at the repository root contains:

```json
{
  "version": "1.0.1",
  "lastUpdated": "2026-01-18",
  "description": "Legal terms version - increment when Terms of Service or Privacy Policy changes"
}
```

### Desktop (TypeScript)

The desktop app uses `packages/shared/src/constants/legal.ts` which reads from `legal-version.generated.ts` — a file generated at build time by `scripts/generate-legal-version.mjs`. This embeds the version as a constant, so no runtime file I/O is needed (important for packaged Electron apps where the source JSON isn't bundled):

```typescript
import { getCurrentLegalVersion, isLegalVersionCurrent } from '@notecove/shared/constants/legal';

// Get current version (embedded at build time)
const version = getCurrentLegalVersion(); // "1.0.1"

// Check if user has accepted current version
const hasAccepted = isLegalVersionCurrent(storedVersion);
```

### iOS (Swift)

The iOS app uses `packages/ios/NoteCove/Constants/LegalConstants.swift` which reads the JSON file from the app bundle:

```swift
import LegalVersionManager

// Get current version
let version = LegalVersionManager.shared.getCurrentLegalVersion()

// Check if user has accepted current version
let hasAccepted = LegalVersionManager.shared.isLegalVersionCurrent(storedVersion)
```

## iOS Bundle Configuration

**Important**: The `legal-version.json` file must be added to the iOS app bundle.

### Steps to Add to Xcode Project

1. Open the iOS project in Xcode
2. Right-click on the NoteCove target in the Project Navigator
3. Select "Add Files to NoteCove..."
4. Navigate to the repository root
5. Select `legal-version.json`
6. Ensure "Copy items if needed" is **unchecked** (to keep single source of truth)
7. Ensure "NoteCove" target is checked
8. Click "Add"

Alternatively, add to `NoteCove.xcodeproj/project.pbxproj`:

```xml
/* legal-version.json in Resources */
{
    isa = PBXBuildFile;
    fileRef = <file_ref_id> /* legal-version.json */;
};
```

And to the Copy Bundle Resources phase:

```xml
files = (
    <file_ref_id> /* legal-version.json in Resources */,
    ...
);
```

## Updating the Legal Version

When the Terms of Service or Privacy Policy changes:

1. Update `/legal/Terms of Service.md` or `/legal/Privacy Policy.md`
2. Update `/website/termsofservice.md` or `/website/privacypolicy.md`
3. Update `/legal-version.json`:
   ```json
   {
     "version": "1.1.0", // Increment version
     "lastUpdated": "2026-02-15", // Update date
     "description": "Legal terms version - increment when Terms of Service or Privacy Policy changes"
   }
   ```
4. Commit all changes together
5. On next app launch, both desktop and iOS will detect the version change
6. Users will be prompted to re-accept the updated terms

## Version Format

Use semantic versioning (semver):

- **Major version** (X.0.0): Significant legal changes requiring immediate re-acceptance
- **Minor version** (1.X.0): Moderate updates to terms
- **Patch version** (1.0.X): Minor clarifications or typo fixes

## Storage

Each platform stores the accepted version:

- **Desktop**: AppStateKey `acceptedTermsVersion` (stored in config file)
- **iOS**: UserDefaults key `acceptedTermsVersion`

Both are stored app-wide (not per-profile).

## Testing

Run tests to ensure version reading works correctly:

```bash
# Desktop (TypeScript)
pnpm --filter @notecove/shared test src/constants/__tests__/legal.test.ts

# iOS (Swift)
# Run tests in Xcode or via xcodebuild
```

## Fallback Behavior

If `legal-version.json` cannot be read:

- Desktop: Returns fallback version "1.0.0"
- iOS: Returns fallback version "1.0.0"

This ensures the app doesn't crash if the file is missing, but developers should investigate why the file can't be read.
