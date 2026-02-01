# Questions - Image Attachments

## Current State Analysis

### What exists today (iOS):

1. **Toolbar button** (`NoteEditorView.swift:440-473`): Uses `ImageStorage.shared.saveImage()` which saves to `{SD}/media/{hash}.{ext}` (legacy hash-based). The imageId returned is a SHA-256 hash prefix.

2. **Paste** (`NoteEditorView.swift:1543-1564`): JS `handlePaste` in `ios-editor.ts:4305-4330` sends base64 to Swift via `postToSwift('imagePasted', ...)`. Swift handler also uses legacy `ImageStorage.shared.saveImageData()`.

3. **Drag-and-drop from Finder**: **No handler exists** in the iOS editor. The `editorProps` in `ios-editor.ts` has `handlePaste` but no `handleDrop`. This explains why dropped images appear broken — TipTap/ProseMirror might handle the drop natively (inserting a file:// URL or data: URL), but there's no code to intercept it, save the image, and create a proper `notecoveImage` node.

4. **Image rendering** (`ios-editor.ts:2094`): The `renderHTML` for `notecoveImage` generates `notecove://image/{sdId}/{imageId}` — this is the **legacy** URL format. The `ImageSchemeHandler` resolves this by looking in `{SD}/media/{imageId}.{ext}`.

5. **New attachment system already exists**: `MediaStorage.swift` has `saveMedia()` and `saveMediaData()` that store to `{SD}/notes/{a}/{b}/{noteId}/attachments/{attachmentId}.{ext}` with base32 IDs and `.meta.json` metadata. The `ImageSchemeHandler.swift` already handles `notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}` URLs.

### What needs to change:

1. **Toolbar button**: Switch from `ImageStorage.saveImage()` to `MediaStorage.saveMedia()` — need noteId and sdId
2. **Paste handler**: Switch from `ImageStorage.saveImageData()` to `MediaStorage.saveMediaData()` — need noteId
3. **Drag-and-drop**: Add a `handleDrop` in `ios-editor.ts` editorProps (or a document-level handler) that intercepts dropped images, sends them to Swift, saves via `MediaStorage`, and inserts a `notecoveImage` node
4. **Image rendering**: Update `renderHTML` and `insertNotecoveImage` to use the new `notecove://media/note/{sdId}/{noteId}/{attachmentId}` URL format
5. **Backward compatibility**: Existing images with legacy hash-based IDs still need to render (the `ImageSchemeHandler` already handles both formats)

## Relevant Design Documents

- `ADR/storage/format-design.md` — Authoritative storage format spec (v3.0), defines attachment directory structure and metadata format
- `ADR/Storage_Implementation_Tenets.md` — Core design principles including base32 IDs, immutable blobs, activity log tracking
- `ADR/storage/supplemental.md` — Platform-specific implementation details

## Questions

### Q1: Scope — Desktop or iOS only?

You mention "add an image to a note" and "dragging from Finder." This sounds like it could be desktop (Electron) or iOS. However:

- Desktop already uses the new co-located attachment system (`media:saveForNote`) when a noteId is available
- iOS is still using the legacy hash-based `ImageStorage`
- "Dragging from Finder" is more of a macOS/desktop concept

**Are we fixing this for iOS, Desktop, or both?**

On Desktop, the drag-and-drop handler in `useEditorImages.ts` already calls `media.saveForNote()` when noteId is available. But the desktop uses ordinal-based IDs (`notes_{noteId}_{ordinal}`) rather than base32 IDs. The ADR specifies base32 IDs for new attachments.

This is just for ios

### Q2: Desktop ordinal vs base32 ID discrepancy

The ADR mandates 26-character Crockford base32 IDs for new attachments (for concurrency safety). However, the desktop currently uses ordinal-based IDs (`notes_{noteId}_0`, `notes_{noteId}_1`). iOS's `MediaStorage.swift` uses base32 IDs.

Should we also address this discrepancy, or leave the desktop ordinal system as-is for now?

ADR is authoritative, so fix it.

### Q3: Activity log recording

The ADR requires recording `media-note|{noteId}|{attachmentId}` in the activity log when attachments are added. iOS's `MediaStorage.saveMedia()` already calls `ActivityLogger.shared.recordActivity()`. Should we verify this is working correctly, or is that out of scope?

Definitely verify

### Q4: Website documentation

This is an internal storage change — images still appear the same to the user. I don't think this warrants website documentation updates. Agree?
agree
