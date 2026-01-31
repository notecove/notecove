# Emoji Module

This module provides emoji support for NoteCove across all platforms (Desktop and iOS).

## Structure

```
src/emojis/
├── data/
│   └── blob-emoji/          # Blob emoji pack assets (source of truth)
│       ├── manifest.json    # Emoji metadata (2,786 emojis)
│       └── *.svg            # 3,591 SVG files (emojis + skin tone variants)
├── blob-emoji-pack.ts       # Blob emoji pack loader
├── emoji-error-handling.ts  # Error handling utilities
├── emoji-loader.ts          # Load emojis from various sources
├── emoji-registry.ts        # Central emoji registry with search
├── emoji-types.ts           # TypeScript type definitions
└── index.ts                 # Module exports
```

## Data Flow

### Shared Package (Source of Truth)

- **Location**: `packages/shared/src/emojis/data/blob-emoji/`
- **Contents**: manifest.json + 3,591 SVG files
- **Size**: ~20 MB (577 KB manifest + ~19 MB SVGs)
- **Source**: C1710/blobmoji repository (Apache 2.0 / OFL 1.1 license)

### Platform Integration

#### Desktop

- **Location**: `packages/desktop/public/emojis/blob-emoji/`
- **Build**: Copy from shared during desktop build
- **Access**: Loaded via HTTP from public directory
- **Path**: `/emojis/blob-emoji/[filename].svg`

#### iOS

- **Location**: `packages/ios/NoteCove/Resources/emojis/blob-emoji/`
- **Build**: Copy from shared using `pnpm --filter @notecove/shared copy:emoji-data-ios`
- **Access**: Loaded from app bundle via `Bundle.main`
- **Path**: `emojis/blob-emoji/[filename].svg`

## Usage

### TypeScript/JavaScript (Desktop)

```typescript
import {
  EmojiRegistry,
  loadUnicodeEmojis,
  loadBlobEmojis,
  getBlobEmojiPack,
} from '@notecove/shared/emojis';

// Create registry
const registry = new EmojiRegistry();

// Load Unicode emojis (from emojibase)
await loadUnicodeEmojis(registry);

// Load blob emojis
const pack = getBlobEmojiPack();
loadBlobEmojis(registry, pack, (filename) => `/emojis/blob-emoji/${filename}`);

// Search emojis
const results = registry.search('smile');
```

### Swift (iOS)

```swift
// Load manifest from bundle
guard let manifestURL = Bundle.main.url(
    forResource: "manifest",
    withExtension: "json",
    subdirectory: "emojis/blob-emoji"
) else { return }

// Load image from bundle
guard let imageURL = Bundle.main.url(
    forResource: "blob-emoji/\(filename)",
    withExtension: nil,
    subdirectory: "emojis"
) else { return }
```

## Build Process

### Initial Setup

The blob emoji assets were copied to shared package:

```bash
# From packages/desktop/public/emojis/blob-emoji/
cp -r ../desktop/public/emojis/blob-emoji/*.svg packages/shared/src/emojis/data/blob-emoji/
```

### iOS Build

#### Manual Copy

To update iOS with latest emoji data from shared:

```bash
cd packages/shared
pnpm copy:emoji-data-ios
```

This copies the entire `src/emojis/data/blob-emoji` directory to `packages/ios/NoteCove/Resources/emojis/blob-emoji/`.

#### Automatic Build Integration (Xcode)

To automatically copy emoji data during Xcode builds:

1. Open `packages/ios/NoteCove.xcodeproj` in Xcode
2. Select the "NoteCove" target
3. Go to "Build Phases" tab
4. Click "+" → "New Run Script Phase"
5. Add this script:
   ```bash
   cd "${SRCROOT}/../shared"
   npm run copy:emoji-data-ios
   ```
6. Move the script phase before "Copy Bundle Resources"
7. Name it "Copy Emoji Data from Shared"

This ensures emoji data is always up-to-date when building the iOS app.

### Desktop Build

Desktop automatically copies emoji data before building via a `prebuild` script in `packages/desktop/package.json`:

```json
{
  "scripts": {
    "prebuild": "pnpm --filter @notecove/shared copy:emoji-data-desktop",
    "build": "electron-vite build"
  }
}
```

The emoji assets are copied to `public/emojis/blob-emoji/` and served via HTTP in development and included in the app bundle for production.

#### Manual Copy (if needed)

```bash
cd packages/shared
pnpm copy:emoji-data-desktop
```

## Manifest Format

The `manifest.json` file contains metadata for all blob emojis:

```json
{
  "id": "blob-emoji",
  "name": "Blob Emoji",
  "version": "1.0.0",
  "author": "C1710/blobmoji",
  "license": "Apache 2.0 / OFL 1.1",
  "source": "https://github.com/C1710/blobmoji",
  "format": "svg",
  "emojis": [
    {
      "shortcode": "blob0023_20e3",
      "filename": "emoji_u0023_20e3.svg",
      "category": "other",
      "tags": ["emoji", "u0023", "20e3"],
      "animated": false
    },
    ...
  ]
}
```

## Emoji Types

### Unicode Emojis

- Loaded from `emojibase` library
- Rendered as Unicode characters
- ~1,800+ emojis supported
- No external files required

### Blob Emojis (Custom Pack)

- 2,786 base emojis
- 805 skin tone variants (empty placeholder files)
- SVG format
- Requires bundled assets

## Performance

### Registry Performance

- **Search**: O(n) where n = emojis starting with same first character
- **Lookup**: O(1) using Map data structure
- **Memory**: ~2-3 MB for Unicode + Blob emojis in registry

### Asset Size

- **Manifest**: 577 KB JSON
- **SVG Files**: ~19 MB total (3,591 files)
- **Average SVG**: ~5-10 KB per file
- **Skin Tone Variants**: 0 bytes (placeholders)

## Future Improvements

1. **Lazy Loading**: Only load emoji pack metadata initially, load SVGs on-demand
2. **Compression**: Pre-compress SVGs or convert to WebP for smaller bundle size
3. **CDN**: Serve emojis from CDN instead of bundling (desktop only)
4. **Caching**: Cache loaded emojis in IndexedDB/UserDefaults
5. **Custom Packs**: Support user-installed emoji packs
6. **Animated Emojis**: Support animated variants (GIF, Lottie)

## Maintenance

### Updating Blob Emojis

To update to a newer version of blob emojis:

1. Clone the latest version:

   ```bash
   git clone https://github.com/C1710/blobmoji /tmp/blobmoji
   ```

2. Copy updated assets:

   ```bash
   cp /tmp/blobmoji/svg/*.svg packages/shared/src/emojis/data/blob-emoji/
   ```

3. Regenerate manifest (if structure changed):

   ```bash
   # Run manifest generation script
   node scripts/generate-blob-emoji-manifest.js
   ```

4. Copy to platforms:
   ```bash
   pnpm --filter @notecove/shared copy:emoji-data-ios
   # Copy to desktop as needed
   ```

### Adding New Emoji Packs

To add a new custom emoji pack:

1. Create pack directory in `src/emojis/data/[pack-id]/`
2. Add manifest.json following the EmojiPack interface
3. Add emoji assets (SVG, PNG, WebP, etc.)
4. Create loader function in a new file `[pack-id]-pack.ts`
5. Export from `index.ts`
6. Update copy scripts for platforms

## Testing

```bash
# Run emoji module tests
cd packages/shared
pnpm test emojis
```

## License

- **Blob Emoji**: Apache 2.0 / OFL 1.1 (see https://github.com/C1710/blobmoji)
- **Emojibase**: MIT License
- **NoteCove Emoji Module**: Same as NoteCove project license
