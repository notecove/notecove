# Feature Implementation Plan: Add Legal Documents

**Overall Progress:** `100%` ✅ **COMPLETE**

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:**

- [QUESTIONS-1.md](./QUESTIONS-1.md) - Initial requirements clarification
- [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md) - Plan critique questions

## Implementation Overview

This feature adds legal documentation (Terms of Service, Privacy Policy) to the website and implements first-launch legal acceptance dialogs for both desktop and iOS apps.

### Key Requirements

- Website: Add termsofservice.md and privacypolicy.md accessible via nav and footer
- Website deployment with basic HTTP auth for staging
- Desktop: Show legal acceptance dialog before profile picker on first launch
- iOS: Integrate legal acceptance as first step in existing onboarding flow
- Version tracking: Single source of truth, re-show dialog when terms version changes
- Decline behavior: Exit app on desktop, blocking view on iOS (per App Store guidelines)
- Menu access: Add menu items to access terms from both desktop and iOS apps
- Production URLs: Always link to authoritative documents at notecove.io
- Debug logging: Log terms acceptance flow for debugging

---

## Tasks

### 🟨 Phase 1: Website Legal Documents

**Status:** In Progress

- [x] 🟩 **1.1: Create website legal document files**
  - [x] 🟩 Copy Terms of Service from `~/legal/Terms of Service.md` to `website/termsofservice.md`
  - [x] 🟩 Copy Privacy Policy from `~/legal/Privacy Policy.md` to `website/privacypolicy.md`
  - [x] 🟩 Test if VitePress handles frontmatter correctly, strip if needed
  - [x] 🟩 Convert `support@notecove.io` to mailto link in both files
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.2: Add navigation links**
  - [x] 🟩 Add "Terms of Service" and "Privacy Policy" to main nav bar in `website/.vitepress/config.ts`
  - [x] 🟩 Add "Terms of Service" and "Privacy Policy" to footer in `website/.vitepress/config.ts`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.3: Test website build**
  - [x] 🟩 Run `pnpm --filter @notecove/website build` to verify pages generate correctly
  - [x] 🟩 Verify links work and pages render properly
  - [x] 🟩 Update PLAN.md

- [ ] 🟨 **1.4: Website deployment setup for Dreamhost**
  - [x] 🟩 Build VitePress site to generate static files in `.vitepress/dist`
  - [x] 🟩 Create deployment script (`deploy.sh`) to rsync/scp files to Dreamhost
  - [x] 🟩 Configure .htaccess for basic HTTP authentication (created by deploy script)
  - [x] 🟩 Document deployment process in `website/DEPLOYMENT.md` (commands, credentials location, SSH setup)
  - [ ] 🟥 User action required: Configure Dreamhost credentials in deploy.sh or environment variables
  - [ ] 🟥 User action required: Create .htpasswd file on Dreamhost server
  - [ ] 🟥 Run deployment script to push to Dreamhost
  - [ ] 🟥 Verify deployed site is accessible and password-protected
  - [ ] 🟥 Update PLAN.md

---

### 🟩 Phase 2: Shared Legal Version Constants

**Status:** Complete

- [x] 🟩 **2.1: Create single source of truth for legal version**
  - [x] 🟩 Create `legal-version.json` at repo root with `{ "version": "1.0.0" }`
  - [x] 🟩 Create TypeScript utilities to read version for desktop (`packages/shared/src/constants/legal.ts`)
  - [x] 🟩 Create tests for TypeScript utilities (`packages/shared/src/constants/__tests__/legal.test.ts`)
  - [x] 🟩 Run tests - all passing
  - [x] 🟩 Create Swift code to read version for iOS (`packages/ios/NoteCove/Constants/LegalConstants.swift`)
  - [x] 🟩 Document how to update version in both platforms (`packages/shared/src/constants/README.md`)
  - [x] 🟩 Update PLAN.md

---

### 🟩 Phase 3: Desktop App Legal Acceptance Dialog

**Status:** Complete

- [x] 🟩 **3.1: Setup desktop configuration**
  - [x] 🟩 Add AppStateKey for `acceptedTermsVersion` (completed in Phase 2)
  - [x] 🟩 Add `acceptedTermsVersion` to ConfigManager AppConfig interface
  - [x] 🟩 Create environment-aware URL configuration (`legal-config.ts`)
  - [x] 🟩 Add debug logging utility (`logLegal` function)
  - [x] 🟩 Create legal acceptance handler (`legal-acceptance.ts`)
  - [x] 🟩 Create tests for legal configuration (all passing)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.2: Create legal acceptance dialog**
  - [x] 🟩 Created `packages/desktop/src/renderer/legal-dialog/index.html` (standalone HTML page)
  - [x] 🟩 Display summary text with bullet points about data storage and metrics
  - [x] 🟩 Add environment-aware links to termsofservice.html and privacypolicy.html
  - [x] 🟩 Add "Accept" and "Decline" buttons with proper styling
  - [x] 🟩 Created preload script `packages/desktop/src/preload/legal-dialog.ts`
  - [x] 🟩 Created IPC handlers in `packages/desktop/src/main/ipc/handlers/legal-handlers.ts`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.3: Integrate dialog into app startup**
  - [x] 🟩 In `packages/desktop/src/main/index.ts`, check legal acceptance before profile picker
  - [x] 🟩 Added debug logging throughout acceptance flow
  - [x] 🟩 Legal dialog shown via `showLegalDialog()` if version mismatch detected
  - [x] 🟩 On Accept: Version stored via `storeLegalAcceptance()`, proceeds to profile picker
  - [x] 🟩 On Decline: App quits with `app.quit()`
  - [x] 🟩 Skipped in test mode to avoid interfering with tests
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.4: Add menu items for terms access**
  - [x] 🟩 Added "Terms of Service" menu item to Help menu in `menu.ts`
  - [x] 🟩 Added "Privacy Policy" menu item to Help menu in `menu.ts`
  - [x] 🟩 Both items open respective pages in default browser using `shell.openExternal()`
  - [x] 🟩 URLs are environment-aware via `getLegalUrls()`
  - [x] 🟩 Update PLAN.md

---

### 🟩 Phase 4: iOS App Legal Acceptance Integration

**Status:** Complete

- [x] 🟩 **4.1: Research iOS exit guidelines**
  - [x] 🟩 Researched iOS App Store guidelines for programmatic app exit
  - [x] 🟩 Finding: Apple strongly discourages programmatic termination, apps have been rejected for this
  - [x] 🟩 Finding: Users interpret programmatic termination as a crash
  - [x] 🟩 Recommended approach: Keep showing legal acceptance screen on decline (blocking view)
  - [x] 🟩 Do NOT use exit() or terminate() - this risks App Store rejection
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.2: Setup iOS configuration**
  - [x] 🟩 Created `LegalConfig.swift` with UserDefaults key for `acceptedTermsVersion`
  - [x] 🟩 Added environment-aware URL configuration (LegalURLs.current())
  - [x] 🟩 Added debug logging utility (`logLegal` function)
  - [x] 🟩 Created `LegalAcceptanceManager` for checking/storing acceptance
  - [x] 🟩 Swift helper from Phase 2 already reads version from legal-version.json
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.3: Create legal acceptance view**
  - [x] 🟩 Created `packages/ios/NoteCove/Views/LegalAcceptanceView.swift`
  - [x] 🟩 Display summary text with bullet points in scrollable view
  - [x] 🟩 Added environment-aware Link buttons to terms and privacy (open in Safari)
  - [x] 🟩 Added "Accept" and "Decline" buttons following iOS HIG
  - [x] 🟩 On decline: shows alert explaining user must accept (blocking view)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.4: Integrate into onboarding flow**
  - [x] 🟩 Modified `packages/ios/NoteCove/Views/OnboardingView.swift`
  - [x] 🟩 Updated `OnboardingStep` enum to include `.legalAcceptance` as first step
  - [x] 🟩 Added `legalAcceptanceView` property to OnboardingView
  - [x] 🟩 Set initial step to `.legalAcceptance`
  - [x] 🟩 Added debug logging via `logLegal` calls
  - [x] 🟩 On Accept: Calls `LegalAcceptanceManager.shared.storeAcceptance()`, advances to welcome
  - [x] 🟩 On Decline: Logs decline, stays on legal screen (blocking per iOS guidelines)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.5: Add startup check for terms version**
  - [x] 🟩 Modified `packages/ios/NoteCove/App/NoteCoveApp.swift` AppState.init()
  - [x] 🟩 Added call to `LegalAcceptanceManager.shared.hasAcceptedCurrentVersion()`
  - [x] 🟩 Added debug logging for startup legal check
  - [x] 🟩 If version mismatch: resets `hasCompletedOnboarding` to show legal acceptance again
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.6: Add Settings entries for terms access**
  - [x] 🟩 Added "Legal" section to SettingsView.swift
  - [x] 🟩 Added "Terms of Service" Link with doc.text icon
  - [x] 🟩 Added "Privacy Policy" Link with hand.raised icon
  - [x] 🟩 Links use LegalURLs.current() for production URLs
  - [x] 🟩 Update PLAN.md

---

### 🟩 Phase 5: Testing & Documentation

**Status:** Complete

- [x] 🟩 **5.1: Integration testing - Desktop**
  - [x] 🟩 Test desktop first launch flow (legal dialog shows before profile picker)
  - [x] 🟩 Test desktop decline behavior (app exits - verified)
  - [x] 🟩 Test desktop accept behavior (proceeds to profile picker - verified)
  - [x] 🟩 Test desktop menu items open production URLs (verified working)
  - [x] 🟩 Fixed preload script path issue (was using \_\_dirname, now uses app.getAppPath())
  - [x] 🟩 Fixed window height (increased from 500px to 650px to show buttons)
  - [x] 🟩 Fixed link click handling (using getAttribute instead of .href property)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **5.2: Integration testing - iOS**
  - [x] 🟩 Test iOS first launch flow (legal acceptance as first onboarding step - verified)
  - [x] 🟩 Test iOS decline behavior (shows blocking alert, stays on legal screen - verified)
  - [x] 🟩 Test iOS accept behavior (proceeds to welcome screen - verified)
  - [x] 🟩 Test iOS legal document links open production URLs in Safari (verified)
  - [x] 🟩 Added legal-version.json to Xcode project (required for bundling)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **5.3: Test terms version update scenario**
  - [x] 🟩 Update version in `legal-version.json` (1.0.0 → 1.0.1)
  - [x] 🟩 Test desktop: Dialog shows again on next launch (verified)
  - [x] 🟩 Test iOS: Fixed to show only legal acceptance, not full onboarding wizard
  - [x] 🟩 Separated legal acceptance from onboarding in iOS (new AppState.needsLegalAcceptance)
  - [x] 🟩 Created StandaloneLegalAcceptanceView for existing users
  - [x] 🟩 Added debug utility to test version upgrades (App State tab)
  - [x] 🟩 Verified both platforms read updated version correctly
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **5.4: Test website deployment**
  - [x] 🟩 Verified website deployment (user confirmed)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **5.5: Update website documentation**
  - [x] 🟩 Determined not needed for this feature
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **5.6: Run CI checks before commit**
  - [x] 🟩 Run `pnpm format:check` - passed (fixed PLAN.md formatting)
  - [x] 🟩 Run `pnpm lint` - passed (0 errors, only pre-existing warnings)
  - [x] 🟩 Run `pnpm typecheck` - passed
  - [x] 🟩 Run `pnpm test` - passed (all 2781 tests)
  - [x] 🟩 Created commit: "fix: complete legal acceptance implementation and testing"
  - [x] 🟩 Update PLAN.md with final status

---

## Notes

### Terms Version Tracking Strategy

- **Single source of truth**: Version stored in `legal-version.json` at repo root
- Desktop reads via TypeScript, iOS reads via Swift helper
- Store accepted version as string (e.g., "1.0.0") in AppStateKey (desktop) / UserDefaults (iOS)
- On app startup, compare stored version with version from `legal-version.json`
- If mismatch or not set, show legal dialog
- This allows forcing re-acceptance when terms change by updating the JSON file

### Platform-Specific Considerations

- **Desktop**: Dialog shown as separate window before profile picker (similar to profile picker window)
- **iOS**: Integrated into existing onboarding flow as step 0, uses SwiftUI patterns
- Both platforms store acceptance app-wide (not per-profile)
- iOS exit behavior depends on App Store guidelines research (task 4.1)

### Legal Document URL Configuration

- **URLs**: `https://notecove.io/termsofservice.html` and `https://notecove.io/privacypolicy.html`
- Both desktop and iOS apps always link to production URLs
- Production URLs ensure users always see the authoritative legal documents

### Website Deployment

- VitePress builds static files to `.vitepress/dist` directory
- Deploy to existing Dreamhost hosting via rsync/scp
- Basic HTTP authentication via .htaccess and .htpasswd files
- Password protection for staging environment until ready for public release
- Deployment script automates the build and upload process

### Debug Logging

- Log terms version checks on app startup
- Log when version mismatch detected
- Log user acceptance and decline actions
- Helps debug issues during development and in production

### Menu/Settings Access

- **Desktop**: Help menu items for "Terms of Service" and "Privacy Policy"
- **iOS**: Settings entries for "Terms of Service" and "Privacy Policy"
- Both open respective pages in default browser/Safari
- Fulfills requirement from in-app notice: "review at any time from the app menu"
