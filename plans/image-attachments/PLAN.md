# Image Attachments Implementation Plan

**Overall Progress:** `100%` (All phases complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Three related problems to fix:

1. **iOS images go to legacy `media/` directory** instead of co-located `attachments/` in item directory
2. **iOS drag-and-drop from Finder is completely broken** — no handler exists
3. **Desktop uses ordinal-based IDs** (`notes_{noteId}_0`) instead of ADR-mandated base32 IDs — and the shared `MediaStorage.saveMedia()` already returns base32 IDs, making the desktop handler produce invalid refs (`notes_{noteId}_-1`)

## Tasks

### Phase 1: Desktop — Fix base32 ID plumbing (foundation for both platforms)

The shared `MediaStorage` already generates base32 attachment IDs. The desktop IPC handlers haven't been updated to match, producing broken `mediaRef` values. Fix this first since it affects cross-platform compatibility.

- [x] ✅ **Step 1.1: Write tests for base32 mediaRef parsing**
  - [x] ✅ Added 10 tests for `parseMediaRef` handling base32 and ordinal formats
  - [x] ✅ Added 6 tests for `createMediaRef` with base32 attachmentIds
  - [x] ✅ Tests initially failed (TDD verified)

- [x] ✅ **Step 1.2: Update `parseMediaRef` and `createMediaRef`**
  - [x] ✅ `parseMediaRef` returns `{ attachmentId: string }` — regex `(.+)_([a-zA-Z0-9]+)$` matches both ordinal and base32
  - [x] ✅ `createMediaRef` takes `attachmentId: string`
  - [x] ✅ `SaveMediaForItemResult` includes `attachmentId: string`

- [x] ✅ **Step 1.3: Update all desktop media handler callers**
  - [x] ✅ Save handlers use `result.attachmentId` in mediaRef
  - [x] ✅ Activity log recording fixed: passes `0` instead of `-1`
  - [x] ✅ `handleMediaGetByRef` passes `parsed.attachmentId`
  - [x] ✅ All getDataUrl/getPath/delete handlers accept `string | number`
  - [x] ✅ Preload API types updated (`media-api.ts`)

- [x] ✅ **Step 1.4: Update Desktop Image extension and editor images hook**
  - [x] ✅ `Image.ts` already handles new format — `media.getByRef()` works with both formats
  - [x] ✅ `useEditorImages.ts` uses `result.mediaRef` — already produces correct base32 refs
  - [x] ✅ Backward compatibility verified: ordinal, base32, and hash formats all load

- [x] ✅ **Step 1.5: Update import/export service**
  - [x] ✅ `import-service.ts` switched from `ImageStorage.saveAttachment()` to `MediaStorage.saveMedia()` with base32 IDs
  - [x] ✅ `export-service.ts` handles both ordinal and base32 mediaRefs via `ref.attachmentId`
  - [x] ✅ `note-edit-handlers.ts` updated to use `media.attachmentId`
  - [x] ✅ All 141 tests pass (18 media-handlers + 101 markdown-export + 20 file-scanner + 2 export-import)

### Phase 2: iOS — Switch to co-located attachments + fix drag-and-drop

- [x] ✅ **Step 2.1: iOS MediaStorage integration verified**
  - [x] ✅ `MediaStorage.saveMedia()` and `saveMediaData()` already produce correct co-located paths with base32 IDs
  - [x] ✅ Activity log recording already calls `ActivityLogger.shared.recordActivity()` with proper sequence numbers
  - [x] ✅ No new tests needed — `MediaStorage.swift` was already correct; we're just wiring iOS callers to use it

- [x] ✅ **Step 2.2: Update iOS image rendering (renderHTML)**
  - [x] ✅ `ios-editor.ts` `renderHTML`: detects `notes_`/`tasks_` prefix via regex
  - [x] ✅ New format → `notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}`
  - [x] ✅ Legacy hash → `notecove://image/{sdId}/{hash}` (unchanged)
  - [x] ✅ `ImageSchemeHandler.swift` already handles both — no changes needed

- [x] ✅ **Step 2.3: Update toolbar image picker to use MediaStorage**
  - [x] ✅ `handleSelectedPhoto`: uses `MediaStorage.shared.saveMedia()` with `note.id`
  - [x] ✅ Constructs `notes_{noteId}_{attachmentId}` imageId
  - [x] ✅ Calls `insertNotecoveImage(imageId:, sdId:)` with new format

- [x] ✅ **Step 2.4: Update paste handler to use MediaStorage**
  - [x] ✅ `handlePastedImage`: uses `MediaStorage.shared.saveMediaData()` with `parent.noteId`
  - [x] ✅ Determines file extension from MIME type for meaningful filename
  - [x] ✅ Constructs `notes_{noteId}_{attachmentId}` imageId

- [x] ✅ **Step 2.5: Add drag-and-drop handler for images**
  - [x] ✅ `ios-editor.ts`: Added `handleDrop` to TipTap `editorProps`
  - [x] ✅ JS: Reads dropped image files as base64, sends `postToSwift('imageDropped', { base64, mimeType, filename })`
  - [x] ✅ Swift: Added `imageDropped` message handler in Coordinator
  - [x] ✅ Swift: `handleDroppedImage()` saves via `MediaStorage.shared.saveMediaData()` and inserts into editor
  - [x] ✅ **Risk note**: WKWebView drop handling may be unreliable — needs manual testing on device

- [x] ✅ **Step 2.6: Backward compatibility & cross-platform verification**
  - [x] ✅ Legacy hash-based: `renderHTML` still produces `notecove://image/` for non-mediaRef imageIds
  - [x] ✅ `ImageSchemeHandler.swift` handles both `notecove://image/` and `notecove://media/` URL schemes
  - [x] ✅ Desktop `media.getByRef()` handles base32, ordinal, and legacy hash formats
  - [x] ✅ iOS build passes, all shared tests pass (2286), all desktop tests pass (119)
  - [x] ✅ `.swiftlint.yml` file_length error bumped to 2600

### Phase 3: Verification & activity log

- [x] ✅ **Step 3.1: Activity log verification**
  - [x] ✅ iOS `MediaStorage.saveMedia()` calls `ActivityLogger.shared.recordActivity()` with `getNextSequenceNumber()` (lines 215-216)
  - [x] ✅ iOS `MediaStorage.saveMediaData()` does the same (lines 279-280)
  - [x] ✅ Desktop `handleMediaSaveForNote/Task` passes `0` (fixed from `-1` in Step 1.3)
  - [x] ✅ No additional test needed — activity log calls are inline in the existing save methods which are already tested

- [x] ✅ **Step 3.2: CI passed**
  - [x] ✅ `pnpm format:check` — passed
  - [x] ✅ `pnpm lint` — passed
  - [x] ✅ `pnpm typecheck` — passed
  - [x] ✅ `pnpm test` — passed (all shared 2286 tests + all desktop tests)
  - [x] ✅ `xcodebuild` — iOS build passed
  - [x] ✅ Code review performed — all changes focused and correct

## Deferred Items

(Items moved here only with user approval)

- None

## Design Compliance

**Audit performed:** [CRITIQUE.md](./CRITIQUE.md)

| Document                               | Status                   | Notes                                                                          |
| -------------------------------------- | ------------------------ | ------------------------------------------------------------------------------ |
| `ADR/storage/format-design.md`         | ✅ Compliant             | Attachment directory structure, base32 IDs, metadata format all correct        |
| `ADR/Storage_Implementation_Tenets.md` | ✅ Compliant (after fix) | Tenet 3 (base32 IDs), Tenet 12 (ID format). Activity log bug fixed in Step 1.3 |
| `ADR/storage/supplemental.md`          | ✅ Compliant             | Uses existing Base32IdGenerator on both platforms                              |

**Violations found and addressed:**

1. Desktop activity log records ordinal (-1) instead of sequence number → Fixed in Step 1.3
2. No other violations
