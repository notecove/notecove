# Questions - iOS App Icon Size

## Analysis

I've examined the icon files and found the root cause:

**Problem**: All current icon images (including the source at `packages/desktop/icons/icon.iconset/`) have:

1. Rounded corners already baked into the image
2. Transparent/white padding around the edges
3. The actual icon content is smaller than the full image dimensions

**Why this matters for iOS**: Apple's iOS automatically applies its signature rounded-corner mask to app icons. When your source image already has rounded corners + padding, iOS adds MORE rounding on top, causing the icon to appear smaller and not filling the square.

**The fix**: For iOS, we need a **full-bleed square icon** (1024x1024) where:

- The green background extends to all edges
- No pre-baked rounded corners
- iOS will apply its own mask

## Questions

### Q1: Do you have access to the original source artwork?

I need a source file to generate a proper iOS icon. Options:

1. **Do you have the original design file** (Figma, Sketch, SVG, AI, PSD) that was used to create these icons? If so, I could extract the elements and generate a full-bleed version.

2. **If not**, I can attempt to programmatically:
   - Extract the green color (#2F5246 or similar)
   - Extract the note icon and "NoteCove" text
   - Reconstruct a full-bleed 1024x1024 image

   This is less ideal as it involves some approximation.

There's a 1024x1024 in packages/desktop/icons/icon.png
It's not full bleed but given the simplicity of the image, being two colors, it seems like the sort of thing you could fix in your sleep.

### Q2: Should the desktop icons also be updated?

The current macOS icons also have the rounded corners pre-baked. macOS guidelines recommend:

- For macOS Big Sur and later: Icons should be full-bleed squares (the system applies the rounded rect mask)
- The current icons with pre-baked corners may look fine but aren't following Apple's current HIG

Would you like me to:

- **A)** Only fix iOS (minimal change)
- **B)** Fix both iOS and update macOS icons to be full-bleed (follows Apple's current guidelines for both platforms)

B
