#!/bin/bash
# Copy JS bundles from shared package to iOS resources
# This script is run as an Xcode build phase

set -e

SHARED_DIR="${SRCROOT}/../../packages/shared"
RESOURCES_DIR="${SRCROOT}/NoteCove/CRDT/Resources"
EDITOR_RESOURCES_DIR="${SRCROOT}/NoteCove/Editor/Resources"

echo "Copying JS bundles from shared package..."

# Copy ios-bridge-bundle.js
if [ -f "${SHARED_DIR}/dist/ios/ios-bridge-bundle.js" ]; then
    cp "${SHARED_DIR}/dist/ios/ios-bridge-bundle.js" "${RESOURCES_DIR}/ios-bridge-bundle.js"
    echo "✓ Copied ios-bridge-bundle.js"
else
    echo "⚠️ ios-bridge-bundle.js not found in ${SHARED_DIR}/dist/ios/"
    echo "  Run 'pnpm --filter @notecove/shared build:ios' to build it"
fi

# Copy ios-editor-bundle.js
if [ -f "${SHARED_DIR}/dist/ios/ios-editor-bundle.js" ]; then
    cp "${SHARED_DIR}/dist/ios/ios-editor-bundle.js" "${EDITOR_RESOURCES_DIR}/ios-editor-bundle.js"
    echo "✓ Copied ios-editor-bundle.js"
else
    echo "⚠️ ios-editor-bundle.js not found in ${SHARED_DIR}/dist/ios/"
    echo "  Run 'pnpm --filter @notecove/shared build:ios-editor' to build it"
fi

echo "Done copying JS bundles"
