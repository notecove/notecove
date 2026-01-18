# Questions - Phase 1

## Website Integration

### 1. URL Structure

You requested the legal docs be at `termsofservice.html` and `privacypolicy.html`. VitePress typically uses markdown files that generate HTML. Should I:

- Create `termsofservice.md` and `privacypolicy.md` at the website root (which will generate the `.html` files)?
- Or do you specifically want plain HTML files (not markdown)?

the md files with those names will suffice

### 2. Navigation Links

Should these legal documents be:

- Added to the main navigation bar?
- Added to the footer?
- Both?
- Neither (accessible only via direct URL)?

Both

### 3. Source Documents

The source documents in `~/legal/` have frontmatter metadata (created, folder, modified, pinned). Should I:

- Strip this frontmatter when converting to website pages?
- Or preserve some of it (e.g., the "Last updated" date)?

preserve assuming that vitepress will do the right thing. If not, kill it.

### 4. Formatting

The source documents are in markdown. Should I:

- Copy them as-is (preserving markdown formatting)?
- Convert the contact email `support@notecove.io` into a mailto link?
- Make any other formatting adjustments?

Let vitepress do what it does. Yes convert the contact email to mailto link

## In-App Terms Display

### 5. Desktop Implementation

For the desktop app first-launch dialog, should it:

- Show before the profile picker?
- Show after the profile picker but before the main window?
- Show after the main window opens (as a modal dialog)?

Before profile picker

### 6. Desktop Dialog UI

Should the desktop first-launch dialog:

- Have "Accept" and "Decline" buttons (where "Decline" exits the app)?
  yes
- Just have a "Continue" or "I Agree" button?
  no
- Include links to the full Terms of Service and Privacy Policy on the website?
  yes
- Display the full in-app terms text, or just a summary with links?
  just summary with links

### 7. iOS Implementation

For iOS, I found an existing comprehensive onboarding flow (`OnboardingView.swift`). Should the legal notice:

- Be added as a new screen before the existing onboarding flow?
- Be integrated into the existing onboarding flow (e.g., as the first step)?
  yes
- Be shown after onboarding is complete?

### 8. iOS Dialog UI

Should the iOS first-launch dialog:

- Match the desktop behavior (accept/decline)?
  yes
- Follow iOS conventions (e.g., scrollable text with checkbox)?
  yes
- Include links to the full Terms and Privacy Policy on the website?
  yes
- Display the full in-app terms text, or just a summary with links?

just summary with links

### 9. Persistence

How should acceptance be tracked:

- Desktop: Store in AppStateKey (seems to exist for other settings)?
  yes
- iOS: Store in UserDefaults (like `hasCompletedOnboarding`)?
  yes
- Should acceptance be per-profile or app-wide?

App wide

### 10. Updates to Terms

If the terms are updated in the future, should users:

- See the dialog again on next launch?
  yes
- Or only see it once ever (first launch only)?
  no
- If they should see it again, how will we track version of terms accepted?
  the same way we track acceptance the first time

### 11. Legal Doc Linking

Should the in-app dialogs link to:

- The website pages (termsofservice.html, privacypolicy.html)?
- A separate in-app view that displays the full terms?
- Both options?

website pages

### 12. Behavior on Decline

If we implement an "Accept/Decline" pattern, what should happen on decline:

- Desktop: Exit the app immediately?
- iOS: Exit the app (is this allowed by App Store guidelines)?
- Or should we not offer a decline option at all?

exit
