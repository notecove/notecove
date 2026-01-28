# Phase 8: Fix Attachment ID Format

**Status:** 🟩 Complete

## Overview

Currently, attachment IDs use sequential ordinals (0, 1, 2, ...). Per the Storage Implementation Tenets, this is NOT safe for concurrent operations - if two instances both add an attachment at the same time, they could both use ordinal 0, creating a conflict.

New attachments MUST use 26-character Crockford base32 IDs for concurrency safety.

## Current State

### Desktop (`packages/shared/src/storage/media-storage.ts`)

- `getNextOrdinal()` - Scans directory for highest ordinal and returns `max + 1`
- `saveMedia()` - Uses ordinal-based naming: `{ordinal}.{ext}` and `{ordinal}.meta.json`
- `getMediaFilePath()` - Builds path with ordinal: `{itemPath}/{ordinal}.{extension}`
- `SaveMediaResult` - Returns `{ ordinal: number, ... }`

### iOS (`packages/ios/NoteCove/Storage/MediaStorage.swift`)

- `getNextOrdinal()` - Scans directory for highest ordinal and returns `max + 1`
- `saveMedia()` - Uses ordinal-based naming: `{ordinal}.{ext}` and `{ordinal}.meta.json`
- `getMediaURL()` - Looks for files matching `{ordinal}.{ext}`
- Returns `(ordinal: Int, sdId: String)`

### URL Scheme (`notecove://media/...`)

- Format: `notecove://media/{itemType}/{sdId}/{itemId}/{ordinal}`
- `ImageSchemeHandler.swift` parses ordinal as `Int(ordinalString)`

### Content References

Notes/tasks reference attachments via URL in their content (e.g., markdown images).

## Required Changes

### Storage Tenets Requirement

From `ADR/Storage_Implementation_Tenets.md`:

> Attachment IDs MUST be 26-character Crockford base32 (same as other IDs).
> Ordinals (0, 1, 2...) are NOT safe because multiple instances may add
> attachments concurrently. Accept existing ordinal-based attachments for
> backward compatibility, but new attachments MUST use base32 IDs.

## Implementation Plan

### Step 1: Update Desktop `media-storage.ts`

**Changes needed:**

1. **Change `SaveMediaResult` interface:**

   ```typescript
   export interface SaveMediaResult {
     attachmentId: string; // Changed from ordinal: number
     filename: string;
     metadataFilename: string;
   }
   ```

2. **Update `saveMedia()` to use base32 IDs:**

   ```typescript
   import { generateBase32Id } from '../utils/id-generation.js';

   async saveMedia(...): Promise<SaveMediaResult> {
     // Instead of: const actualOrdinal = ordinal ?? (await this.getNextOrdinal(...));
     const attachmentId = generateBase32Id();
     const filename = `${attachmentId}.${extension}`;
     const metadataFilename = `${attachmentId}.meta.json`;
     // ...
   }
   ```

3. **Update path methods to accept string IDs:**

   ```typescript
   getMediaFilePath(itemType, itemId, attachmentId: string, mimeType): string
   getMediaMetadataPath(itemType, itemId, attachmentId: string): string
   ```

4. **Add backward compatibility for reading:**
   - `readMedia()` should accept both ordinals (numbers converted to strings) and base32 IDs
   - `listMedia()` should recognize both ordinal and base32 filenames
   - `discoverMediaOnDisk()` should work with both formats

**Files to modify:**

- `packages/shared/src/storage/media-storage.ts`

### Step 2: Update iOS `MediaStorage.swift`

**Changes needed:**

1. **Add base32 ID generation:**
   Either import from JS bridge or implement in Swift:

   ```swift
   private func generateBase32AttachmentId() -> String {
       let crockfordBase32 = "0123456789abcdefghjkmnpqrstvwxyz"
       var bytes = [UInt8](repeating: 0, count: 17)
       _ = SecRandomCopyBytes(kSecRandomDefault, 17, &bytes)
       // Encode to 26 characters...
   }
   ```

2. **Change return type:**

   ```swift
   func saveMedia(...) throws -> (attachmentId: String, sdId: String)
   ```

3. **Update `MediaInfo` struct:**

   ```swift
   struct MediaInfo {
       let attachmentId: String  // Changed from ordinal: Int
       let filename: String
       // ...
   }
   ```

4. **Add backward compatibility:**
   - `getMediaURL()` should check for both ordinal and base32 filenames
   - `listMedia()` should recognize both formats

**Files to modify:**

- `packages/ios/NoteCove/Storage/MediaStorage.swift`

### Step 3: Update URL Scheme Handler

**Changes needed:**

1. **Update URL format documentation:**
   - New: `notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}`
   - `attachmentId` can be either ordinal (for legacy) or base32 ID

2. **Update `ImageSchemeHandler.swift`:**

   ```swift
   private func handleOrdinalBasedMedia(url: URL, urlSchemeTask: WKURLSchemeTask) {
       // Parse attachment ID (could be ordinal or base32)
       let attachmentId = pathComponents[3]

       // Try to find media by attachment ID
       let mediaURL = try findMediaFile(in: mediaDir, attachmentId: attachmentId)
   }

   private func findMediaFile(in mediaDir: URL, attachmentId: String) throws -> URL {
       // Check for each extension
       for ext in extensions {
           let fileURL = mediaDir.appendingPathComponent("\(attachmentId).\(ext)")
           if FileManager.default.fileExists(atPath: fileURL.path) {
               return fileURL
           }
       }
       // Also try treating attachmentId as ordinal for legacy support...
   }
   ```

**Files to modify:**

- `packages/ios/NoteCove/Storage/ImageSchemeHandler.swift`

### Step 4: Update Desktop Protocol Handler

Check if there's a desktop equivalent of the URL scheme handler that needs updating.

**Files to check:**

- `packages/desktop/src/` - Search for media URL handling

### Step 5: Update Tests

**New tests:**

- `packages/shared/src/__tests__/media-storage-base32.test.ts`
  - Test `saveMedia()` returns base32 ID
  - Test backward compatibility reading ordinal files
  - Test both formats in `listMedia()`
  - Test `discoverMediaOnDisk()` with both formats

**Existing tests to update:**

- `packages/shared/src/__tests__/media-storage.test.ts` - Update for new return type
- `packages/ios/NoteCoveTests/MediaStorageTests.swift` - Update for new return type
- `packages/ios/NoteCoveTests/MediaSchemeHandlerTests.swift` - Add base32 ID tests

### Step 6: Update Documentation

- Update `website/architecture/storage-architecture.md` - New URL format
- Update inline documentation in affected files

## File Changes Summary

### New Files

- `packages/shared/src/__tests__/media-storage-base32.test.ts`

### Modified Files

- `packages/shared/src/storage/media-storage.ts`
- `packages/ios/NoteCove/Storage/MediaStorage.swift`
- `packages/ios/NoteCove/Storage/ImageSchemeHandler.swift`
- `packages/shared/src/__tests__/media-storage.test.ts`
- `packages/ios/NoteCoveTests/MediaStorageTests.swift`
- `packages/ios/NoteCoveTests/MediaSchemeHandlerTests.swift`
- `website/architecture/storage-architecture.md`

## Acceptance Criteria

- [x] New attachments use 26-character Crockford base32 IDs on both platforms
- [x] Existing ordinal-based attachments can still be read
- [x] URL scheme works with both ordinal and base32 IDs
- [x] All media-related tests pass
- [x] Desktop and iOS can read each other's attachments (both old and new format)

## Backward Compatibility

Critical: Both platforms must continue to read existing ordinal-based attachments:

1. **File discovery**: When listing attachments, recognize both `{ordinal}.{ext}` and `{base32id}.{ext}`
2. **URL handling**: Accept both formats in the URL scheme
3. **No migration needed**: Old files stay as-is, only new files use base32 IDs
4. **Content references**: Existing URLs in note content continue to work

## Risks

1. **Cross-platform sync**: Ensure both platforms use the same base32 generation
2. **URL scheme compatibility**: Old URLs must continue to work
3. **Content references**: Notes with old ordinal URLs must still display images

## Dependencies

- No blocking dependencies
- Phase 9 (Enforce 26-char Crockford Base32) will build on this

## Progress Log

### Completed

1. **Desktop `media-storage.ts`** - Updated to use base32 IDs:
   - Changed `SaveMediaResult.attachmentId` from `ordinal: number` to `attachmentId: string`
   - Changed `MediaInfo.attachmentId` from `ordinal: number` to `attachmentId: string`
   - Changed `DiscoveredMedia.attachmentId` from `ordinal: number` to `attachmentId: string`
   - Added `isOrdinalAttachmentId()` helper function
   - `saveMedia()` now generates base32 IDs by default
   - All methods accept string attachment IDs (backward compatible with ordinal strings)
   - Kept deprecated `ordinal` field for backward compatibility (-1 for base32 IDs)

2. **Desktop tests** - Updated for new interface:
   - `packages/shared/src/__tests__/media-storage-base32.test.ts` - New test file (17 tests)
   - `packages/shared/src/storage/__tests__/media-storage.test.ts` - Updated existing tests
   - `packages/desktop/src/main/__tests__/media-attachment-integration.test.ts` - Updated

3. **Desktop IPC handlers** - Updated:
   - `packages/desktop/src/main/ipc/handlers/note-edit-handlers.ts` - Uses `attachmentId`

4. **iOS `Base32IdGenerator.swift`** - New file for ID generation:
   - `generate()` - Creates 26-char Crockford base32 IDs
   - `isValidBase32Id()` - Validates base32 format
   - `isOrdinalId()` - Detects ordinal strings ("0", "1", etc.)
   - Used by both InstanceID and MediaStorage

5. **iOS `MediaStorage.swift`** - Updated to use base32 IDs:
   - `saveMedia()` now generates base32 IDs by default
   - `saveMediaData()` now generates base32 IDs by default
   - `getMediaURL()` accepts string attachment IDs
   - `readMediaMetadata()` accepts string attachment IDs
   - `listMedia()` properly handles both base32 and ordinal filenames
   - Changed `MediaInfo` struct to include `attachmentId: String`
   - Removed obsolete `getNextOrdinal()` function
   - Updated file header documentation

6. **iOS `ImageSchemeHandler.swift`** - Updated for base32 IDs:
   - Supports both base32 and ordinal attachment IDs in URLs
   - Checks both new co-located path and legacy media path for files
   - `findMediaFile()` accepts string attachment IDs
   - Updated documentation with new URL format

7. **iOS Tests** - Updated:
   - `MediaStorageTests.swift` - Added base32 ID tests, updated MediaInfo usage
   - `MediaSchemeHandlerTests.swift` - Added base32 URL parsing tests

8. **Pre-existing issues fixed during implementation**:
   - Fixed `DeletionLogger.swift` comment nesting issue (nested `/*` in doc comment)
   - Fixed `SnapshotManager.swift` optional binding issue
   - Added `SnapshotManager.swift` to Xcode project
   - Added `Base32IdGenerator.swift` to Xcode project
   - Fixed `TaskTrackingIntegrationTests.swift` Task API changes (slugShort/slugFull)
   - Fixed `TaskStorageTests.swift` TaskInfo API changes (color parameter)
   - Fixed `MediaStorageTests.swift` metadata encoding field names

### Acceptance Criteria Status

- [x] New attachments use 26-character Crockford base32 IDs on both platforms
- [x] Existing ordinal-based attachments can still be read
- [x] URL scheme works with both ordinal and base32 IDs
- [x] All media-related tests pass
- [x] Desktop and iOS can read each other's attachments (both old and new format)

### Remaining

- Documentation updates to `website/architecture/storage-architecture.md` (optional, can be done in future phase)
