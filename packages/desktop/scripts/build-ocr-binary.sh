#!/usr/bin/env bash
# Build the macOS Vision OCR binary from Swift source.
# Output: packages/desktop/bin/ocr-macos (universal binary: arm64 + x86_64)
#
# Run from the repository root or the packages/desktop directory.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SRC="$DESKTOP_DIR/src/swift/ocr-pdf.swift"
OUT="$DESKTOP_DIR/bin/ocr-macos"
TMP_ARM="$DESKTOP_DIR/bin/.ocr-macos-arm64"
TMP_X86="$DESKTOP_DIR/bin/.ocr-macos-x86_64"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "ocr-macos binary can only be built on macOS" >&2
  exit 1
fi

echo "Building ocr-macos (arm64)…"
swiftc -O \
  -sdk "$(xcrun --sdk macosx --show-sdk-path)" \
  -target arm64-apple-macos11.0 \
  -framework PDFKit -framework Vision -framework AppKit \
  "$SRC" -o "$TMP_ARM"

echo "Building ocr-macos (x86_64)…"
swiftc -O \
  -sdk "$(xcrun --sdk macosx --show-sdk-path)" \
  -target x86_64-apple-macos11.0 \
  -framework PDFKit -framework Vision -framework AppKit \
  "$SRC" -o "$TMP_X86"

echo "Creating universal binary…"
lipo -create "$TMP_ARM" "$TMP_X86" -output "$OUT"
rm -f "$TMP_ARM" "$TMP_X86"

chmod +x "$OUT"
echo "Built: $OUT ($(file "$OUT" | grep -o 'Mach-O.*'))"
