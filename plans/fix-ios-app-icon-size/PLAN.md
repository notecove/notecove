# Feature Implementation Plan: Full-Bleed App Icons

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Convert the app icons from having pre-baked rounded corners to full-bleed squares, so iOS and macOS can apply their own masks properly.

## Solution

Used ImageMagick color quantization to:

1. Flatten the original icon on the target green background
2. Quantize to exactly 2 colors (green + white/cream)
3. This snapped all anti-aliased edge pixels to exact colors, eliminating the visible outline

Command used:

```bash
magick packages/desktop/icons/icon.png \
  -background 'rgb(47,80,67)' -flatten \
  -quantize RGB +dither -colors 2 \
  -fill 'rgb(47,80,67)' -fuzz 30% -opaque 'rgb(47,80,67)' \
  /tmp/fullbleed-quant.png
```

## Tasks

- [x] 🟩 **Step 1: Analyze current icon and extract colors**
  - [x] 🟩 Green color: rgb(47, 80, 67) / #2F5043
  - [x] 🟩 White/cream color: rgb(248, 248, 238)

- [x] 🟩 **Step 2: Create full-bleed 1024x1024 master icon**
  - [x] 🟩 Used color quantization approach to eliminate edge artifacts
  - [x] 🟩 Result: clean 2-color full-bleed image

- [x] 🟩 **Step 3: Generate iOS icon**
  - [x] 🟩 Copied to `packages/ios/NoteCove/Assets.xcassets/AppIcon.appiconset/AppIcon.png`

- [x] 🟩 **Step 4: Generate macOS iconset**
  - [x] 🟩 Generated all sizes in `packages/desktop/icons/icon.iconset/`
  - [x] 🟩 Updated `packages/desktop/icons/icon.png`
  - [x] 🟩 Updated `packages/desktop/build/icon.png`

- [x] 🟩 **Step 5: Verify**
  - [x] 🟩 Visually verified icons look correct
  - [x] 🟩 No code changes, so lint/typecheck/test not affected

## Files Changed

- `packages/ios/NoteCove/Assets.xcassets/AppIcon.appiconset/AppIcon.png`
- `packages/desktop/icons/icon.png`
- `packages/desktop/build/icon.png`
- `packages/desktop/icons/icon.iconset/icon_*.png` (all 10 files)

## Deferred Items

- None
