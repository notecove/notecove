#!/usr/bin/env bash
# gen-icons.sh — Regenerate all desktop icon assets from SVG sources.
#
# Requires:
#   rsvg-convert  (brew install librsvg)
#   iconutil      (bundled with macOS Xcode CLI tools)
#   convert       (brew install imagemagick)
#
# Sources:
#   logo-mark-fullbleed.svg — full-bleed (no bg radius); macOS squircle-clips .app icons
#   logo-mark.svg           — rx=112 rounded bg, waves clipped; for Win/Linux and DMG
#
# Outputs:
#   packages/desktop/build/icon.icns        — macOS .app icon (fullbleed)
#   packages/desktop/build/icon.png         — Linux icon (rounded)
#   packages/desktop/build/icon.ico         — Windows icon (rounded)
#   packages/desktop/build/icon-rounded.icns — macOS DMG icon (rounded, optional)
#   packages/desktop/icons/icon.icns        — copy of app icon
#   packages/desktop/icons/icon.png         — copy of rounded PNG
#   packages/desktop/icons/icon.iconset/    — fullbleed iconset

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SVG_FULLBLEED="$REPO_ROOT/website/public/images/logo-mark-fullbleed.svg"
SVG_ROUNDED="$REPO_ROOT/website/public/images/logo-mark.svg"
BUILD_DIR="$REPO_ROOT/packages/desktop/build"
ICONS_DIR="$REPO_ROOT/packages/desktop/icons"

# Validate dependencies
for cmd in rsvg-convert iconutil convert; do
  if ! command -v "$cmd" &>/dev/null; then
    echo "Error: '$cmd' not found." >&2
    case "$cmd" in
      rsvg-convert) echo "  Install: brew install librsvg" >&2 ;;
      convert)      echo "  Install: brew install imagemagick" >&2 ;;
      iconutil)     echo "  Install: xcode-select --install" >&2 ;;
    esac
    exit 1
  fi
done

WORK="$(mktemp -d /tmp/notecove-icons-XXXXXX)"
trap "rm -rf '$WORK'" EXIT

render() {
  local svg="$1" size="$2" out="$3"
  rsvg-convert -w "$size" -h "$size" "$svg" -o "$out"
}

echo "Rendering PNGs..."

# Fullbleed sizes
for size in 16 32 64 128 256 512 1024; do
  render "$SVG_FULLBLEED" "$size" "$WORK/fb_${size}.png"
done

# Rounded sizes (for Win, Linux, DMG)
for size in 16 32 48 64 128 256 512 1024; do
  render "$SVG_ROUNDED" "$size" "$WORK/rd_${size}.png"
done

# --- macOS .app iconset (fullbleed) ---
ICONSET_FB="$WORK/icon.iconset"
mkdir -p "$ICONSET_FB"
cp "$WORK/fb_16.png"   "$ICONSET_FB/icon_16x16.png"
cp "$WORK/fb_32.png"   "$ICONSET_FB/icon_16x16@2x.png"
cp "$WORK/fb_32.png"   "$ICONSET_FB/icon_32x32.png"
cp "$WORK/fb_64.png"   "$ICONSET_FB/icon_32x32@2x.png"
cp "$WORK/fb_128.png"  "$ICONSET_FB/icon_128x128.png"
cp "$WORK/fb_256.png"  "$ICONSET_FB/icon_128x128@2x.png"
cp "$WORK/fb_256.png"  "$ICONSET_FB/icon_256x256.png"
cp "$WORK/fb_512.png"  "$ICONSET_FB/icon_256x256@2x.png"
cp "$WORK/fb_512.png"  "$ICONSET_FB/icon_512x512.png"
cp "$WORK/fb_1024.png" "$ICONSET_FB/icon_512x512@2x.png"

iconutil -c icns "$ICONSET_FB" -o "$BUILD_DIR/icon.icns"
echo "  ✓ build/icon.icns  (fullbleed — macOS squircle-clips .app)"

# --- macOS DMG / rounded icns ---
ICONSET_RD="$WORK/icon-rounded.iconset"
mkdir -p "$ICONSET_RD"
cp "$WORK/rd_16.png"   "$ICONSET_RD/icon_16x16.png"
cp "$WORK/rd_32.png"   "$ICONSET_RD/icon_16x16@2x.png"
cp "$WORK/rd_32.png"   "$ICONSET_RD/icon_32x32.png"
cp "$WORK/rd_64.png"   "$ICONSET_RD/icon_32x32@2x.png"
cp "$WORK/rd_128.png"  "$ICONSET_RD/icon_128x128.png"
cp "$WORK/rd_256.png"  "$ICONSET_RD/icon_128x128@2x.png"
cp "$WORK/rd_256.png"  "$ICONSET_RD/icon_256x256.png"
cp "$WORK/rd_512.png"  "$ICONSET_RD/icon_256x256@2x.png"
cp "$WORK/rd_512.png"  "$ICONSET_RD/icon_512x512.png"
cp "$WORK/rd_1024.png" "$ICONSET_RD/icon_512x512@2x.png"

iconutil -c icns "$ICONSET_RD" -o "$BUILD_DIR/icon-rounded.icns"
echo "  ✓ build/icon-rounded.icns  (baked rounding — DMG)"

# --- Linux PNG (rounded) ---
cp "$WORK/rd_512.png" "$BUILD_DIR/icon.png"
echo "  ✓ build/icon.png  (rounded — Linux)"

# --- Windows ICO (rounded, multi-size) ---
convert \
  "$WORK/rd_16.png" \
  "$WORK/rd_32.png" \
  "$WORK/rd_48.png" \
  "$WORK/rd_64.png" \
  "$WORK/rd_128.png" \
  "$WORK/rd_256.png" \
  "$BUILD_DIR/icon.ico"
echo "  ✓ build/icon.ico  (rounded — Windows)"

# --- icons/ directory (fullbleed icns + iconset, rounded png) ---
cp "$BUILD_DIR/icon.icns" "$ICONS_DIR/icon.icns"
cp "$WORK/rd_512.png"     "$ICONS_DIR/icon.png"
cp "$ICONSET_FB/"*        "$ICONS_DIR/icon.iconset/"
echo "  ✓ icons/  updated"

echo ""
echo "Done. Regenerated all icon assets."
echo ""
echo "Note: electron-builder.json5 uses build/icon-rounded.icns for DMG."
echo "If you haven't already, add to the dmg section:"
echo '  "icon": "build/icon-rounded.icns"'
