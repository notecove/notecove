# Emoji Data Migration to Shared Package

## Summary

Successfully migrated blob emoji assets from platform-specific locations to the shared package as the single source of truth. Both iOS and Desktop now reference emoji data from `@notecove/shared`.

## What Changed

### Before

- **Desktop**: Emoji SVGs in `packages/desktop/public/emojis/blob-emoji/` (3,591 files)
- **iOS**: Emoji SVGs in `packages/ios/NoteCove/Resources/emojis/blob-emoji/` (3,591 placeholder files, 0 bytes)
- **No shared source**: Each platform maintained its own copy

### After

- **Shared (Source of Truth)**: `packages/shared/src/emojis/data/blob-emoji/`
  - manifest.json (577 KB)
  - 3,591 SVG files (~20 MB total)
- **Desktop**: Copies from shared during prebuild
- **iOS**: Copies from shared before building (manual or via Xcode script)

## Files Created/Modified

### New Files

1. `packages/shared/src/emojis/blob-emoji-pack.ts` - TypeScript module to load blob emoji manifest
2. `packages/shared/src/emojis/data/blob-emoji/manifest.json` - Copied from desktop
3. `packages/shared/src/emojis/data/blob-emoji/*.svg` - 3,591 SVG files copied from desktop
4. `packages/shared/src/emojis/README.md` - Comprehensive documentation
5. `packages/shared/src/emojis/MIGRATION.md` - This file
6. `packages/shared/scripts/copy-emoji-data-to-ios.mjs` - Build script for iOS
7. `packages/shared/scripts/copy-emoji-data-to-desktop.mjs` - Build script for Desktop

### Modified Files

1. `packages/shared/src/emojis/index.ts` - Added export for `blob-emoji-pack`
2. `packages/shared/package.json` - Added emoji copy scripts and export paths
3. `packages/desktop/package.json` - Added `prebuild` script to auto-copy emojis
4. `packages/ios/NoteCove/Resources/emojis/blob-emoji/*` - Updated with actual SVG content
5. `packages/desktop/public/emojis/blob-emoji/*` - Refreshed from shared source

## Build Process Integration

### Desktop (Automatic)

Desktop automatically copies emoji data before each build:

```json
{
  "scripts": {
    "prebuild": "pnpm --filter @notecove/shared copy:emoji-data-desktop"
  }
}
```

When you run `pnpm build` in desktop, it automatically runs the prebuild script first.

### iOS (Manual or Xcode Integration)

#### Option 1: Manual (Current)

Run before building iOS app:

```bash
cd packages/shared
pnpm copy:emoji-data-ios
```

#### Option 2: Xcode Run Script Phase (Recommended)

Add a Run Script build phase in Xcode (see README.md for instructions) to automatically copy emoji data before each build.

## Package Exports

The shared package now exports emoji functionality:

```typescript
// Main emoji module
import {
  EmojiRegistry,
  loadUnicodeEmojis,
  loadBlobEmojis,
  getBlobEmojiPack,
} from '@notecove/shared/emojis';

// Direct manifest access
import { blobEmojiManifest } from '@notecove/shared/emojis';

// Or import from specific path
import manifest from '@notecove/shared/emojis/blob-emoji-manifest';
```

## Architecture Benefits

### 1. Single Source of Truth

- Emoji data lives in one place: `packages/shared/src/emojis/data/`
- Platforms copy from shared during build
- No divergence between platforms

### 2. Simplified Updates

To update blob emojis:

```bash
# 1. Update shared package
cp new-emoji-files/* packages/shared/src/emojis/data/blob-emoji/

# 2. Copy to all platforms
cd packages/shared
pnpm copy:emoji-data-all
```

### 3. Smaller Git Diffs

- Platform emoji directories are build artifacts (can be gitignored in future)
- Only need to update shared package in version control

### 4. Type Safety

TypeScript can import and validate emoji manifest structure across platforms.

### 5. Consistent Behavior

Both platforms use identical emoji data, ensuring consistent user experience.

## Verification

### Check Shared Package

```bash
cd packages/shared
ls -la src/emojis/data/blob-emoji/
# Should show manifest.json + 3,591 SVG files
```

### Check Desktop

```bash
cd packages/desktop
ls -la public/emojis/blob-emoji/
# Should show manifest.json + 3,591 SVG files (copied from shared)
```

### Check iOS

```bash
cd packages/ios
ls -la NoteCove/Resources/emojis/blob-emoji/
# Should show manifest.json + 3,591 SVG files (copied from shared)
```

### Build Tests

```bash
# Test shared package builds
cd packages/shared
pnpm typecheck  # Should pass
pnpm build      # Should succeed

# Test emoji copy scripts
pnpm copy:emoji-data-ios      # Should copy to iOS
pnpm copy:emoji-data-desktop  # Should copy to Desktop
pnpm copy:emoji-data-all      # Should copy to both

# Test desktop build
cd ../desktop
pnpm build      # Should auto-copy emojis in prebuild
```

## File Sizes

- **Manifest**: 577 KB JSON
- **SVG Files**: ~20 MB total (3,591 files)
- **Average SVG**: ~5-10 KB per emoji
- **Skin Tone Variants**: 0 bytes (805 placeholder files)
- **Base Emojis**: 2,786 emojis with content

## Next Steps

### Recommended

1. **Add Xcode Run Script**: Automate iOS emoji copy in Xcode build phases
2. **Update .gitignore**: Consider gitignoring platform emoji directories since they're build artifacts
3. **CI/CD Integration**: Ensure CI builds run emoji copy scripts
4. **Documentation**: Update developer docs with new emoji architecture

### Optional

1. **Compression**: Pre-compress SVGs or convert to WebP for smaller bundles
2. **Lazy Loading**: Load emoji SVGs on-demand instead of bundling all
3. **CDN**: Serve emojis from CDN in desktop app (not applicable for iOS)

## Rollback

If needed to rollback this change:

1. Restore platform-specific emoji directories from git history
2. Remove shared emoji copy scripts from package.json
3. Remove `blob-emoji-pack.ts` and emoji data from shared
4. Update platform build processes to not depend on shared emojis

## Testing Checklist

- [x] Shared package typechecks successfully
- [x] Shared package builds successfully
- [x] Emoji manifest exports correctly
- [x] Copy scripts work for iOS
- [x] Copy scripts work for Desktop
- [x] Desktop prebuild integration works
- [ ] iOS app loads emojis correctly from bundle
- [ ] Desktop app loads emojis correctly from public directory
- [ ] Emoji picker works on both platforms

## Questions?

See `README.md` in this directory for comprehensive documentation, or contact the team.
