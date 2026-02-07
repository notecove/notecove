# Feature Implementation Plan: Blob Emoji iOS Fix

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Fix blob emojis appearing as empty blocks on iOS by extending `ImageSchemeHandler` to support loading bundled assets via a `notecove://bundle/...` URL scheme.

## Tasks

- [x] 🟩 **Step 1: Write failing test for bundle asset loading**
  - [x] 🟩 Add XCTest that verifies `notecove://bundle/emojis/blob-emoji/{filename}` resolves correctly
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Extend ImageSchemeHandler to support bundle assets**
  - [x] 🟩 Add `handleBundleAsset` method to load files from Bundle
  - [x] 🟩 Add routing for `notecove://bundle/...` URLs in `webView(_:start:)`
  - [x] 🟩 (SVG MIME type already supported in `mimeTypeForExtension`)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Update emoji URL generator in ios-editor.ts**
  - [x] 🟩 Change `getImageUrl` to return `notecove://bundle/emojis/blob-emoji/${filename}`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Run tests and verify fix**
  - [x] 🟩 Run iOS tests to verify bundle asset loading works
  - [x] 🟩 Run full CI (format, lint, typecheck, test)
  - [x] 🟩 Update PLAN.md

## Deferred Items

None

## Changes Made

1. **packages/ios/NoteCove/Storage/ImageSchemeHandler.swift**
   - Added `handleBundleAsset` method to load files from app Bundle
   - Added routing for `notecove://bundle/...` URLs
   - Added `bundleResourceNotFound` error case

2. **packages/ios/NoteCoveTests/ImageSchemeHandlerTests.swift**
   - Added `testBundleAssetLoading` - verifies bundle assets load via scheme handler
   - Added `testBundleEmojiDirectoryExists` - verifies emoji files exist in bundle
   - Added `NavigationDelegate` helper for async WebView testing

3. **packages/shared/src/ios-editor.ts**
   - Changed `getImageUrl` from relative path to `notecove://bundle/...` URL
