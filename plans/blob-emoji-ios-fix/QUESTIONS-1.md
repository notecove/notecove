# Questions - Blob Emoji iOS Bug

## Root Cause Analysis

The blob emojis appear as empty blocks on iOS because of **broken relative image URLs**.

### The Problem

1. **URL Generation** in `packages/shared/src/ios-editor.ts:4444`:

   ```typescript
   const getImageUrl = (filename: string) => `emojis/blob-emoji/${filename}`;
   ```

   This generates relative paths like `emojis/blob-emoji/accordion.svg`

2. **HTML Loading** in `packages/ios/NoteCove/Views/NoteEditorView.swift:1242`:

   ```swift
   webView.loadHTMLString(htmlContent, baseURL: nil)
   ```

   With `baseURL: nil`, the WKWebView has no base URL to resolve relative paths against.

3. **Result**: When the WebView tries to load `emojis/blob-emoji/accordion.svg`, it can't resolve where this file is because there's no base URL. The image fails to load silently, showing empty blocks.

### Why Unicode Emojis Work

Unicode emojis work because they're rendered as actual text characters (`span.textContent = unicode`), not as image URLs. No file loading is required.

### Existing Infrastructure

The app already has `ImageSchemeHandler` that handles `notecove://` URLs for loading images from storage directories. Currently it supports:

- `notecove://image/{sdId}/{hashId}` - legacy hash-based images
- `notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}` - attachment-based media

The blob emoji SVGs are bundled in `packages/ios/NoteCove/Resources/emojis/blob-emoji/`.

---

## Relevant Design Documents

- `ADR/integration/ipc-protocol.md` - May be relevant for understanding how iOS/WebView communicate
- No specific ADR exists for emoji rendering or bundle asset loading

---

## Verification Strategy

### Applicable Strategies

1. **Unit Tests**: Test URL generation logic
2. **iOS Testing (XCTest)**: Test that blob emoji URLs resolve correctly in WebView
3. **Manual Verification**: Visual check that blob emojis render correctly (can be minimized)

### Reference

- See `ADR/testing/README.md` for testing patterns (if it exists)

---

## Questions for User

### Q1: Fix Approach

I see two reasonable approaches:

**Option A (Recommended): Add bundle asset handler to ImageSchemeHandler**

- Add support for `notecove://bundle/emojis/blob-emoji/{filename}`
- Load files from the app Bundle instead of storage directory
- Change the URL generator to use this scheme
- Cleanest approach - extends existing infrastructure

**Option B: Set baseURL when loading HTML**

- Change `loadHTMLString(htmlContent, baseURL: nil)` to use Bundle URL as baseURL
- Risk: Might break the custom `notecove://` scheme handling for user images
- The comment at line 1231 says baseURL:nil is used "for better custom scheme support"

Do you want me to proceed with Option A, or do you have a different approach in mind?

A

### Q2: Website Documentation

This is a bug fix, not a new feature. No website documentation updates needed.

## agree

## No More Questions

Pending your answer to Q1, I'm ready to proceed.
