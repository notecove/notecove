# Plan Critique Questions

## Website URL and Deployment

### 1. Website Domain

The plan assumes the website is deployed at `https://notecove.io/`. Is this correct, or is it a different domain? If the website isn't deployed yet, what should the links in the apps point to during development?

That is correct.

### 2. Website Deployment Status

Is the website currently deployed and accessible? If not, should we:

- Use placeholder URLs for now and update them later?
- Wait to implement the app dialogs until the website is deployed?
- Use local file:// URLs for development testing?

It's implemented but not deployed -- I'd like to know how to deploy it and have it be password protected for now -- simple htaccess basic auth is fine for right now until it's ready to be unveiled properly

## Version Constant Sharing

### 3. Shared Constants Between Desktop and iOS

The plan creates separate constants files for desktop (TypeScript) and iOS (Swift) with the same version number ("1.0.0"). Should we:

- Keep them separate and manually keep them in sync?
- Create a single source of truth (e.g., a JSON file or script) that both platforms read from?
- Accept that they might drift and that's okay (desktop and iOS terms could have different versions)?

single source of truth

## iOS App Store Compliance

### 4. iOS Exit on Decline

iOS App Store guidelines can be strict about apps that exit programmatically. Should I:

- Research the current guidelines before implementing?
  yes

## Testing and Development

### 5. Testing Links Before Website Deployment

If the website isn't deployed yet, how should we test the app dialogs during development? Should we:

- Add a development mode that uses localhost URLs?
  yes -- we can run `pnpm dev` in the website directory
- Mock the links for testing?
- Only test the UI flow without actually clicking the links?

it's not deployed... yet, but could be quickly

## Logging and Debugging

### 6. Debug Logging

Should we add logging for the terms acceptance flow (e.g., logging when acceptance is checked, when version mismatches are detected, when acceptance is stored)? This would help debug issues during development and potentially in production.

yes

## Menu Access to Terms

### 7. Terms Access From App Menu

The in-app terms notice says "You can review the full Terms of Service and Privacy Policy at any time from the app menu." Should we also:

- Add menu items on desktop to open the website terms pages?
  yes
- Add settings entries on iOS to open the website terms pages?
  yes
- Or is this something that already exists or will be added separately?
  no
