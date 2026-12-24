#!/usr/bin/env bash
# Re-sign resources/NoteCoveShareExtension.appex with a Developer ID certificate so
# the app can be notarized. The Xcode build signs it with an Apple Development
# identity (no secure timestamp, get-task-allow entitlement), which notarization
# rejects. Run after build-mac-share-extension.sh and before electron-builder.
#
# Identity: $CSC_NAME if set, otherwise the first "Developer ID Application" in the keychain.
# No-ops on non-macOS or when no Developer ID identity is available (dev builds).

set -euo pipefail

if [[ "$(uname)" != "Darwin" ]]; then
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
APPEX="$DESKTOP_DIR/resources/NoteCoveShareExtension.appex"

IDENTITY="${CSC_NAME:-}"
if [[ -z "$IDENTITY" ]]; then
  IDENTITY="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)"
fi
if [[ -z "$IDENTITY" ]]; then
  echo "[sign-mac-share-extension] No Developer ID identity found; leaving appex as built."
  exit 0
fi
if [[ ! -d "$APPEX" ]]; then
  echo "[sign-mac-share-extension] ERROR: $APPEX not found" >&2
  exit 1
fi

# App extensions must be sandboxed. Deliberately omits get-task-allow (the source
# entitlements file carries it for debugging, which notarization rejects).
ENTITLEMENTS="$(mktemp -t nc-share-ext).plist"
trap 'rm -f "$ENTITLEMENTS"' EXIT
cat >"$ENTITLEMENTS" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.security.app-sandbox</key>
	<true/>
</dict>
</plist>
PLIST

echo "[sign-mac-share-extension] Signing with: $IDENTITY"
codesign --force --sign "$IDENTITY" --options runtime --timestamp \
  --entitlements "$ENTITLEMENTS" "$APPEX"
codesign --verify --strict "$APPEX"
echo "[sign-mac-share-extension] Done"
