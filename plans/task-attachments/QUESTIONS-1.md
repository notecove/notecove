# Questions - Round 1: Task Attachments (Phase 10 Adaptation)

## Context

The original Phase 10 plan was written when NoteCove used content-addressable storage (`{SD}/media/{hash}.{ext}`). The codebase has since migrated to **co-located storage** where attachments live alongside their parent items:

- `{SD}/notes/{first}/{second}/{noteId}/attachments/{attachmentId}.{ext}`
- `{SD}/tasks/{first}/{second}/{taskId}/attachments/{attachmentId}.meta.json`

This changes the implementation significantly from the original plan.

## Relevant Design Documents

Based on ADR/README.md and exploration of the codebase:

**Must Read:**

- `ADR/storage/format-design.md` - Storage format specification (includes attachment structure)
- `ADR/storage/supplemental.md` - Platform-specific implementation details
- `ADR/storage/sync-coordination.md` - Activity logs and sync behavior

**May Be Relevant:**

- `ADR/integration/ipc-protocol.md` - IPC handlers for attachment operations (if desktop changes are needed)

## Architecture & Scope

### Q1: Task-Only vs Notes-and-Tasks?

The original PROMPT.md states: "the extra attachment types should be considered for enabling for notes."

The Phase 10 plan implements PDFs and videos for both notes AND tasks. However, tasks don't exist yet in the current codebase (they were planned for earlier phases that weren't completed).

Should this feature:

- **A)** Implement PDFs and videos for notes only (tasks will inherit them when tasks are implemented later)
- **B)** Implement the full task system first, then add attachments to both
- **C)** Implement PDFs and videos for notes now, and we'll add task support in a separate feature later

My recommendation: **A** - Focus on notes, tasks will inherit the architecture later. This keeps scope manageable.

Tasks exist now. They didn't originally. So implement in both

### Q2: Platform Scope

The original plan included iOS support. Should this feature include:

- **A)** Desktop only (Electron)
- **B)** Desktop + iOS
- **C)** Desktop first, iOS in a follow-up phase

My recommendation: **B** - iOS is important for the user, and the attachment architecture should work cross-platform from the start.

B

### Q3: Deduplication Strategy

The original plan assumed content-addressable storage with global deduplication (same file = same hash = stored once).

With co-located storage, each attachment is stored per-item. If I attach the same PDF to 5 different notes, there are 5 copies.

Should we:

- **A)** Accept duplication (simpler, consistent with current architecture)
- **B)** Add hash-based deduplication at the SD level (store once, reference many times)
- **C)** Add hash-based deduplication but keep copies (detect duplicates, show user, let them decide)

My recommendation: **A** for MVP - Deduplication adds complexity. Cloud storage is cheap. Users can manually manage duplicates.

A

## Data Model

### Q4: Database Schema - Extend ImageCache or New Attachments Table?

Current schema has `images` table (v8+ migration) that caches image metadata:

```sql
CREATE TABLE images (
  id TEXT PRIMARY KEY,
  sd_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  size INTEGER NOT NULL,
  created INTEGER NOT NULL
);
```

For PDFs and videos, should we:

- **A)** Rename `images` → `attachments` and add nullable columns for PDF/video metadata
- **B)** Keep `images` table separate, create new `attachments` table for PDFs/videos
- **C)** Don't use a database table at all, only use `.meta.json` files

My recommendation: **A** - Rename and extend. It's a cleaner model and supports type-specific metadata.

Example:

```sql
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  sd_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  type TEXT NOT NULL, -- 'image', 'pdf', 'video'
  size INTEGER NOT NULL,
  created INTEGER NOT NULL,

  -- Image-specific
  width INTEGER,
  height INTEGER,

  -- PDF-specific
  page_count INTEGER,
  pdf_title TEXT,
  pdf_author TEXT,

  -- Video-specific
  duration REAL,
  codec TEXT
);
```

Agree with A

### Q5: Metadata File Format

Current attachments have `.meta.json` files:

```json
{
  "filename": "original-filename.png",
  "mimeType": "image/png",
  "size": 1024000,
  "created": 1699028345123
}
```

Should PDF and video metadata include:

- **A)** Same fields as images (just filename, mimeType, size, created)
- **B)** Extended fields (pageCount, duration, codec, etc.)
- **C)** Hybrid: basic fields in `.meta.json`, extended fields in database only

My recommendation: **C** - Keep `.meta.json` minimal and portable. Extended metadata goes in the database cache.

B - not all types will fill all fields, that's ok. Also, since this is in an SD, another instance that becomes aware of the new attachment will want the information. Stuff in the database doesn't go to other instances.

## Thumbnail Generation

### Q6: Thumbnail Strategy

PDFs and videos need thumbnails for preview. Should we:

- **A)** Generate and store thumbnails alongside attachments (`{attachmentId}_thumb.jpg`)
- **B)** Generate on-demand and cache in memory/temp folder
- **C)** Generate and store in a separate `thumbnails/` directory per item

My recommendation: **A** - Store thumbnails alongside attachments (`{attachmentId}_thumb.jpg` in the same `attachments/` folder). This keeps related files together and syncs automatically.

A

### Q7: Thumbnail Generation Tools

For PDF thumbnail generation:

- Desktop: `pdf-lib` + `pdf-to-png-converter` (Node.js)
- iOS: PDFKit (native)

For video thumbnail generation:

- Desktop: `fluent-ffmpeg` (requires ffmpeg binary)
- iOS: AVFoundation (native)

Do you have ffmpeg available on desktop, or should we use a different approach for video thumbnails?

I may have it, but users may not, and I don't want to require any other things installed. So unless we plan to bundle ffmpeg, we should use some other library.

### Q8: When to Generate Thumbnails?

Should thumbnails be generated:

- **A)** Immediately when attachment is added (blocking operation)
- **B)** Asynchronously after attachment is added (non-blocking, background)
- **C)** Lazily on first view (on-demand)

My recommendation: **B** - Async generation. Don't block the UI, but generate proactively so thumbnails are ready when needed.

Agree - B

## TipTap Integration

### Q9: TipTap Node Types

Should PDFs and videos be:

- **A)** Separate node types (`pdf`, `video`) like the original plan
- **B)** A single generic `attachment` node type with a `type` attribute
- **C)** Extensions of the existing `notecoveImage` node

My recommendation: **A** - Separate node types. PDFs and videos have different UI (player controls, page navigation) and should be distinct.

A - agree

### Q10: Inline vs Block Rendering

Images are currently block-level (not inline). Should PDFs and videos be:

- **A)** Block-level only (like images)
- **B)** Support both inline and block (configurable)

My recommendation: **A** - Block-level only. Inline PDFs/videos don't make semantic sense and complicate the UI.

A - agree

### Q11: PDF Viewer - Embedded or Modal?

When a user clicks a PDF in a note, should it:

- **A)** Open in a modal overlay (full-screen viewer)
- **B)** Embed a viewer inline in the note (collapsible)
- **C)** Open in external PDF viewer (system default)

My recommendation: **A** - Modal overlay for desktop. System viewer for iOS (native behavior).

Agree with A

### Q12: Video Player - Embedded or External?

When a user clicks a video in a note, should it:

- **A)** Play inline in the note (embedded player)
- **B)** Open in a modal overlay
- **C)** Open in external video player (system default)

My recommendation: **A** - Inline embedded player for both desktop and iOS. This is the modern expected behavior.

A

## File Size Limits

### Q13: Maximum File Sizes

The original plan suggested:

- Images: 50MB
- PDFs: 100MB
- Videos: 500MB

Are these limits acceptable, or should they be different?

Should we:

- **A)** Enforce hard limits (reject files above the limit)
- **B)** Warn users but allow (user discretion)
- **C)** No limits, let cloud storage providers handle it

My recommendation: **A** - Hard limits. Large files cause sync issues and poor UX. Users can compress videos or split large PDFs.

C

## MIME Type Support

### Q14: Supported Formats

The original plan lists:

- **PDFs**: `application/pdf` (`.pdf`)
- **Videos**: `video/mp4`, `video/webm`, `video/quicktime`, `video/x-msvideo` (`.mp4`, `.webm`, `.mov`, `.avi`)

Should we support all of these, or start with a subset?

My recommendation: Start with:

- PDFs: `application/pdf` only
- Videos: `video/mp4`, `video/webm` (cross-platform, web-friendly)
  - Skip `.mov` (large files, not widely compatible)
  - Skip `.avi` (legacy format)

.mov are still pretty common, if we can support that without too much more work, lets do. But otherwise agree with your recommendation

## iOS Specific

### Q15: iOS File Picker Integration

iOS needs to import PDFs and videos from:

- Photos app (videos)
- Files app (PDFs, videos)
- Camera (videos - future, out of scope?)

Should this feature include:

- **A)** Import from Files app only
- **B)** Import from Files + Photos app
- **C)** Import from Files + Photos + Camera (record video in-app)

My recommendation: **B** - Files and Photos. Camera recording is a separate feature.

B

### Q16: iOS Storage Format Compatibility

iOS uses the same co-located storage format as desktop (`{SD}/notes/.../attachments/`). No questions here, just confirming this will work seamlessly with iCloud sync.

yup it will (with the caveat that {SD}/tasks/.../attachments/ should work also)

## Verification Strategy

Based on `ADR/testing/README.md` (if it exists), the verification strategy should include:

### Automated Testing

| Strategy            | Tests                                                                 | Status   |
| ------------------- | --------------------------------------------------------------------- | -------- |
| Unit Tests          | Attachment storage, metadata extraction, thumbnail generation         | 🟥 To Do |
| E2E Tests (Desktop) | Insert PDF, view PDF, navigate pages, insert video, play video        | 🟥 To Do |
| E2E Tests (iOS)     | Import PDF from Files, view PDF, import video from Photos, play video | 🟥 To Do |
| Integration Tests   | Cross-instance sync of attachments, metadata sync                     | 🟥 To Do |

### Manual Verification

Only include items that CANNOT be automated:

| Check                              | Why Manual?                                             | Status   |
| ---------------------------------- | ------------------------------------------------------- | -------- |
| Video playback quality/performance | Subjective, depends on file encoding                    | 🟥 To Do |
| PDF rendering quality              | Subjective, may vary by PDF structure                   | 🟥 To Do |
| Thumbnail visual quality           | Automated tests can check existence, not visual quality | 🟥 To Do |

### Additional Questions on Testing

**Q17:** Should we test multi-instance sync of large attachments (e.g., 100MB PDF syncing between two desktop instances)?

My recommendation: Yes, but as a separate integration test. Use a smaller test file for E2E tests (fast CI).

**Q18:** Should we test attachment deletion/cleanup when a note is deleted?

My recommendation: Yes, this is critical. Orphaned attachments waste storage. Add unit tests and E2E tests.

## Website Documentation

### Q19: Feature Documentation

This is a significant feature. Should it be added to the website?

If so:

- **Which platforms?** Desktop and iOS (per Q2 answer)
- **New page or existing?** New top-level feature page: "Attachments" or "Rich Media Support"
- **What to include?** Supported formats, file size limits, how to add attachments, how to view them

My recommendation: Yes, add a new feature page. Users will want to know what media types are supported.

### Q20: Should this be added to the feature list on the website?

The feature might not warrant top-level inclusion if it's just "we support PDFs and videos now."

My recommendation: Add a brief mention to the existing "Rich Editor" or "Notes" feature page, plus a dedicated page for details.

## Open Questions

### Q21: Error Handling

If PDF thumbnail generation fails (corrupted PDF, unsupported version), should we:

- **A)** Show a generic PDF icon placeholder
- **B)** Show an error icon/message
- **C)** Retry generation or fall back to external viewer

My recommendation: **A** - Graceful degradation. Show a generic PDF icon, don't block the user.

### Q22: Duplicate Filename Handling

If a user adds two attachments with the same filename (`report.pdf`) to the same note, what happens?

- **A)** Error - disallow duplicates
- **B)** Auto-rename (`report-1.pdf`, `report-2.pdf`)
- **C)** Allow duplicates (different attachment IDs, same filename)

My recommendation: **C** - Allow duplicates. Attachment IDs are unique, filenames are just metadata.

### Q23: Attachment Re-Use

If I want to attach the same PDF to multiple notes (without duplicating the file), can I:

- **A)** Not possible (must re-upload for each note)
- **B)** Use a "copy reference" feature (like inter-note links)
- **C)** Out of scope for this feature

My recommendation: **A** for MVP - Re-upload is simpler. "Copy reference" is a future enhancement (related to Q3 deduplication).

---

## Summary

**Key Questions Needing Answers:**

- Q1: Task-only vs notes-and-tasks?
- Q2: Platform scope (desktop-only vs desktop+iOS)?
- Q3: Deduplication strategy?
- Q4: Database schema approach?
- Q7: Do you have ffmpeg for video thumbnails?
- Q13: File size limits acceptable?
- Q14: MIME type support (full or subset)?
- Q15: iOS file picker scope?

All other questions have recommendations that I'll use for the plan unless you object.

Something I forgot to mention is that we should provide a way for users to save the attachment outideof notecove
