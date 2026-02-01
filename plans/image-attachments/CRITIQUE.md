# Plan Critique

## Ordering Issues

### 1. Activity log fix belongs in Phase 1, not Phase 3

The desktop `handleMediaSaveForNote` does:

```typescript
await logger.recordActivity('media-note', noteId, result.ordinal);
```

With base32 IDs, `result.ordinal` is `-1`. This writes `media-note|{noteId}|-1` to the activity log — **broken right now**. This must be fixed in Step 1.3 as part of the handler updates, not deferred to Phase 3 verification. Phase 3 should _verify_ it works, not fix it.

### 2. Rendering change (Step 2.2) before storage changes is correct

The plan has renderHTML update (Step 2.2) before the storage changes (Steps 2.3-2.5). This is good because:

- We can manually test rendering by crafting new-format imageIds
- The storage changes depend on the rendering working

### 3. Phase 1 before Phase 2 is correct

The `notes_{noteId}_{attachmentId}` format is established by Phase 1. iOS needs to produce the same format. Desktop needs to be able to render iOS-produced imageIds and vice versa.

## Missing Items

### 4. Cross-platform compatibility test

No explicit step to verify that:

- An imageId produced by iOS (`notes_{noteId}_{base32Id}`) renders correctly on Desktop
- An imageId produced by Desktop (`notes_{noteId}_{base32Id}`) renders correctly on iOS

This should be a sub-item in Phase 2.6 or Phase 3.

### 5. `useEditorImages.ts` needs updating too

The desktop drag-and-drop handler in `useEditorImages.ts` currently constructs the image node using `result.mediaRef` which will change format. This file needs to be checked in Step 1.4 alongside `Image.ts`. Lines 196-213 create image nodes from the mediaRef returned by `media.saveForNote()`.

### 6. iOS `handlePastedImage` doesn't just need noteId — it needs raw Data handling

`MediaStorage.saveMediaData()` takes raw `Data`, not a `UIImage`. The paste handler receives base64-encoded data from JS. It currently decodes to `Data` then passes to `ImageStorage.saveImageData()`. This path is actually simpler than the toolbar path (no UIImage conversion needed). The plan's step 2.4 should note this distinction.

## Design Document Compliance

### ADR/storage/format-design.md

- **Attachment directory**: `{item}/attachments/{attachmentId}.{ext}` ✓ Plan compliant
- **attachmentId format**: 26-char Crockford base32 ✓ Plan compliant
- **Activity log for media**: `media-note|{noteId}|{seq}` — the plan needs to ensure the third field is a proper sequence number, not the ordinal (-1). See Issue #1 above.

### ADR/Storage_Implementation_Tenets.md

- **Tenet 12** (base32 IDs): ✓ Plan addresses this for both platforms
- **Tenet 3** (attachment IDs must be base32): ✓ Plan compliant
- **Tenet 3** (accept ordinals for backward compat): ✓ Plan includes backward compat
- **Tenet 1** (single writer): ✓ Attachments written by single instance
- **Tenet 11** (no dot prefix): ✓ No dot-prefixed files

### ADR/storage/supplemental.md

- **Base32IdGenerator location**: `packages/ios/NoteCove/Utilities/Base32IdGenerator.swift` — iOS already has this ✓
- **Desktop ID generation**: `packages/shared/src/utils/id-generation.ts` — already imported by `media-storage.ts` ✓

### Violations Found

1. **Desktop activity log recording passes ordinal (-1) instead of sequence number** — needs fix in Phase 1
2. No other ADR violations detected in the plan

## Risk Assessment

### Low risk

- iOS toolbar/paste changes are straightforward swaps of storage class
- The `ImageSchemeHandler.swift` already handles both URL formats

### Medium risk

- **parseMediaRef regex**: The noteId may contain characters that complicate parsing. Current regex `/^notes_(.+)_(\d+)$/` uses greedy `.+` which works because ordinals are pure digits. With base32 attachmentIds (alphanumeric), we need a different approach. Recommended: match the last `_`-delimited segment as attachmentId, since base32 IDs never contain underscores and neither do ordinals.
- **Desktop backward compat**: Existing notes have ordinal-based imageIds in their CRDT documents. These must continue to render. The plan mentions this but it's critical.

### Higher risk

- **Drag-and-drop on iOS**: WKWebView's drop handling on iOS can be finicky. The `handleDrop` ProseMirror handler may not fire for all drop types on iOS Safari's web engine. May need native-side drop handling as fallback.

## Recommendations

1. Move activity log fix from Phase 3 to Phase 1 Step 1.3
2. Add `useEditorImages.ts` to Step 1.4
3. Add explicit cross-platform compat verification step
4. Add a sub-item in Step 2.5 to test WKWebView drop behavior and have fallback plan
5. In Step 2.4, note that paste handler works with raw `Data`, not `UIImage`
