# Feature Implementation Plan: Add Legal Documents

**Overall Progress:** `35%`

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
- Decline behavior: Exit app (research iOS guidelines first)
- Menu access: Add menu items to access terms from both desktop and iOS apps
- Development mode: Support localhost URLs for testing before deployment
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

### 🟨 Phase 3: Desktop App Legal Acceptance Dialog

**Status:** In Progress

- [x] 🟩 **3.1: Setup desktop configuration**
  - [x] 🟩 Add AppStateKey for `acceptedTermsVersion` (completed in Phase 2)
  - [x] 🟩 Add `acceptedTermsVersion` to ConfigManager AppConfig interface
  - [x] 🟩 Create environment-aware URL configuration (`legal-config.ts`)
  - [x] 🟩 Add debug logging utility (`logLegal` function)
  - [x] 🟩 Create legal acceptance handler (`legal-acceptance.ts`)
  - [x] 🟩 Create tests for legal configuration (all passing)
  - [x] 🟩 Update PLAN.md

- [ ] 🟥 **3.2: Create FirstLaunchDialog component**
  - [ ] 🟥 Write test for FirstLaunchDialog component (should render summary text, have Accept/Decline buttons, include links to website)
  - [ ] 🟥 Create `packages/desktop/src/renderer/src/components/FirstLaunchDialog.tsx`
  - [ ] 🟥 Display summary text from "In app terms and privacy notice.md"
  - [ ] 🟥 Add environment-aware links to termsofservice.html and privacypolicy.html
  - [ ] 🟥 Add "Accept" and "Decline" buttons
  - [ ] 🟥 Run tests to verify component
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **3.3: Integrate dialog into app startup**
  - [ ] 🟥 Write test for terms acceptance check logic
  - [ ] 🟥 In `packages/desktop/src/main/index.ts`, check `acceptedTermsVersion` before profile picker
  - [ ] 🟥 Add debug logging: log when checking version, when version mismatch detected
  - [ ] 🟥 If version doesn't match `CURRENT_TERMS_VERSION`, show legal dialog window (similar to profile picker)
  - [ ] 🟥 On Accept: Store `CURRENT_TERMS_VERSION` in AppStateKey, log acceptance, proceed to profile picker
  - [ ] 🟥 On Decline: Log decline, exit app with `app.quit()`
  - [ ] 🟥 Run tests to verify logic
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **3.4: Add menu items for terms access**
  - [ ] 🟥 Write test for menu items opening terms URLs
  - [ ] 🟥 Add "Terms of Service" menu item to Help menu (or appropriate menu)
  - [ ] 🟥 Add "Privacy Policy" menu item to Help menu (or appropriate menu)
  - [ ] 🟥 Both items open respective pages in default browser with environment-aware URLs
  - [ ] 🟥 Run tests to verify menu items
  - [ ] 🟥 Update PLAN.md

---

### 🟥 Phase 4: iOS App Legal Acceptance Integration

**Status:** To Do

- [ ] 🟥 **4.1: Research iOS exit guidelines**
  - [ ] 🟥 Research current iOS App Store guidelines for programmatic app exit
  - [ ] 🟥 Document findings and recommended approach for decline behavior
  - [ ] 🟥 If exit not allowed, design alternative (e.g., show blocking alert, disable app functionality)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.2: Setup iOS configuration**
  - [ ] 🟥 Add UserDefaults key for `acceptedTermsVersion` in iOS package
  - [ ] 🟥 Add environment-aware URL configuration (production: https://notecove.io, development: http://localhost:5173)
  - [ ] 🟥 Add debug logging utility for legal acceptance flow
  - [ ] 🟥 Create Swift helper to read version from `legal-version.json`
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.3: Create legal acceptance view**
  - [ ] 🟥 Write test for LegalAcceptanceView (should render summary text, have Accept/Decline buttons, include links to website)
  - [ ] 🟥 Create `packages/ios/NoteCove/Views/LegalAcceptanceView.swift`
  - [ ] 🟥 Display summary text from "In app terms and privacy notice.md" in scrollable view
  - [ ] 🟥 Add environment-aware links to website terms and privacy policy (open in Safari)
  - [ ] 🟥 Add "Accept" and "Decline" buttons following iOS HIG
  - [ ] 🟥 Run tests to verify view
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.4: Integrate into onboarding flow**
  - [ ] 🟥 Write test for onboarding flow with legal acceptance as first step
  - [ ] 🟥 Modify `packages/ios/NoteCove/Views/OnboardingView.swift` to add legal acceptance as step 0
  - [ ] 🟥 Update `OnboardingStep` enum to include `.legalAcceptance`
  - [ ] 🟥 Add debug logging: log when showing legal view, when user accepts/declines
  - [ ] 🟥 On Accept: Store `CURRENT_TERMS_VERSION` in UserDefaults, log acceptance, advance to welcome screen
  - [ ] 🟥 On Decline: Log decline, implement exit per guidelines research (task 4.1)
  - [ ] 🟥 Run tests to verify flow
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.5: Add startup check for terms version**
  - [ ] 🟥 Write test for terms version check on app startup
  - [ ] 🟥 In `packages/ios/NoteCove/App/NoteCoveApp.swift` or `ContentView`, check `acceptedTermsVersion`
  - [ ] 🟥 Add debug logging: log when checking version, when version mismatch detected
  - [ ] 🟥 If version doesn't match `CURRENT_TERMS_VERSION`, reset `hasCompletedOnboarding` to show legal acceptance again
  - [ ] 🟥 Run tests to verify check
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.6: Add Settings entries for terms access**
  - [ ] 🟥 Write test for Settings entries opening terms URLs
  - [ ] 🟥 Add "Terms of Service" entry to Settings
  - [ ] 🟥 Add "Privacy Policy" entry to Settings
  - [ ] 🟥 Both items open respective pages in Safari with environment-aware URLs
  - [ ] 🟥 Run tests to verify Settings entries
  - [ ] 🟥 Update PLAN.md

---

### 🟥 Phase 5: Testing & Documentation

**Status:** To Do

- [ ] 🟥 **5.1: Integration testing - Desktop**
  - [ ] 🟥 Test desktop first launch flow (should show legal dialog before profile picker)
  - [ ] 🟥 Test desktop decline behavior (app should exit)
  - [ ] 🟥 Test desktop accept behavior (should proceed to profile picker)
  - [ ] 🟥 Test desktop menu items open correct URLs
  - [ ] 🟥 Test desktop development mode (localhost URLs)
  - [ ] 🟥 Verify debug logging output
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.2: Integration testing - iOS**
  - [ ] 🟥 Test iOS first launch flow (legal acceptance as first onboarding step)
  - [ ] 🟥 Test iOS decline behavior (per guidelines from task 4.1)
  - [ ] 🟥 Test iOS accept behavior (should proceed to welcome screen)
  - [ ] 🟥 Test iOS Settings entries open correct URLs
  - [ ] 🟥 Test iOS development mode (localhost URLs)
  - [ ] 🟥 Verify debug logging output
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.3: Test terms version update scenario**
  - [ ] 🟥 Update version in `legal-version.json`
  - [ ] 🟥 Test desktop: Verify dialog shows again on next launch
  - [ ] 🟥 Test iOS: Verify legal acceptance shows again on next launch
  - [ ] 🟥 Verify both platforms read updated version correctly
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.4: Test website deployment**
  - [ ] 🟥 Verify staging deployment is accessible with password
  - [ ] 🟥 Test links from apps open correct pages on staging
  - [ ] 🟥 Verify Terms of Service renders correctly
  - [ ] 🟥 Verify Privacy Policy renders correctly
  - [ ] 🟥 Test navigation links and footer links
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.5: Update website documentation**
  - [ ] 🟥 Review if this feature warrants mention in website docs (likely not needed)
  - [ ] 🟥 If needed, update relevant guide pages
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.6: Run CI checks before commit**
  - [ ] 🟥 Run `pnpm format:check` and fix any issues
  - [ ] 🟥 Run `pnpm lint` and fix any issues
  - [ ] 🟥 Run `pnpm typecheck` and fix any issues
  - [ ] 🟥 Run `pnpm test` and fix any failures
  - [ ] 🟥 Update PLAN.md with final status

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

### Environment-Aware URL Configuration

- **Production**: `https://notecove.io/termsofservice.html` and `https://notecove.io/privacypolicy.html`
- **Development**: `http://localhost:5173/termsofservice.html` and `http://localhost:5173/privacypolicy.html`
- Both desktop and iOS apps detect environment and use appropriate URLs
- Development mode allows testing before website deployment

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
