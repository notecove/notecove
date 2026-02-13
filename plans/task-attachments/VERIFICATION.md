# Verification Strategy

## Automated Testing

### Unit Tests

| Component                  | Tests                                                                                         | Status   |
| -------------------------- | --------------------------------------------------------------------------------------------- | -------- |
| Attachment Types           | Type guards, MIME type mappings, attachment interface validation                              | 🟥 To Do |
| Database Migration         | Up/down migration, data integrity, index creation                                             | 🟥 To Do |
| Metadata Serialization     | .meta.json read/write, extended fields, backward compatibility                                | 🟥 To Do |
| PDF Storage Service        | Store PDF, extract metadata, write to filesystem, database insertion                          | 🟥 To Do |
| PDF Thumbnail Generation   | Generate thumbnail, save to filesystem, error handling (corrupted PDF)                        | 🟥 To Do |
| Video Storage Service      | Store video, extract metadata, write to filesystem, database insertion                        | 🟥 To Do |
| Video Thumbnail Generation | Generate thumbnail, save to filesystem, error handling (corrupted video)                      | 🟥 To Do |
| IPC Handlers (Desktop)     | Add PDF/video, get path, export, get thumbnail                                                | 🟥 To Do |
| iOS Attachment Storage     | Store PDF/video, extract metadata, write to filesystem, database insertion (XCTest)           | 🟥 To Do |
| iOS Thumbnail Generation   | Generate PDF/video thumbnails using native APIs (XCTest)                                      | 🟥 To Do |
| Attachment Deletion        | Delete attachment file, thumbnail, metadata, database record, cleanup on note/task deletion   | 🟥 To Do |

### E2E Tests (Desktop - Playwright)

| Test                            | Description                                                        | Status   |
| ------------------------------- | ------------------------------------------------------------------ | -------- |
| Insert PDF into note            | Open file picker, select PDF, verify node appears in editor       | 🟥 To Do |
| Open PDF viewer                 | Click PDF node, verify modal viewer opens                          | 🟥 To Do |
| Navigate PDF pages              | Use prev/next buttons, jump to page, verify page changes           | 🟥 To Do |
| Zoom PDF                        | Zoom in/out, fit to width, verify zoom level changes               | 🟥 To Do |
| Export PDF                      | Right-click PDF node, choose "Save As...", verify file saved       | 🟥 To Do |
| Delete PDF attachment           | Delete PDF node, verify file and metadata removed                  | 🟥 To Do |
| Insert video into note          | Open file picker, select video, verify node appears in editor      | 🟥 To Do |
| Play video inline               | Click play button, verify video plays                              | 🟥 To Do |
| Video playback controls         | Play/pause, seek, volume, fullscreen, verify controls work         | 🟥 To Do |
| Export video                    | Right-click video node, choose "Save As...", verify file saved     | 🟥 To Do |
| Delete video attachment         | Delete video node, verify file and metadata removed                | 🟥 To Do |
| Insert PDF into task            | Same as note PDF insertion, but for task descriptions              | 🟥 To Do |
| Insert video into task          | Same as note video insertion, but for task descriptions            | 🟥 To Do |
| PDF thumbnail displays          | Verify thumbnail loads and displays correctly                      | 🟥 To Do |
| Video thumbnail displays        | Verify thumbnail loads and displays correctly                      | 🟥 To Do |
| Corrupted PDF handling          | Try to open corrupted PDF, verify graceful fallback                | 🟥 To Do |
| Corrupted video handling        | Try to play corrupted video, verify graceful fallback              | 🟥 To Do |
| Note with many PDFs             | Insert 10+ PDFs, verify editor performance is acceptable           | 🟥 To Do |
| Note with many videos           | Insert 10+ videos, verify editor performance is acceptable         | 🟥 To Do |

### E2E Tests (iOS - XCUITest)

| Test                            | Description                                                        | Status   |
| ------------------------------- | ------------------------------------------------------------------ | -------- |
| Import PDF from Files app       | Tap "Insert PDF", select from Files, verify node appears          | 🟥 To Do |
| Open PDF viewer                 | Tap PDF node, verify PDFKit viewer opens                           | 🟥 To Do |
| Navigate PDF pages              | Swipe pages, verify navigation works                               | 🟥 To Do |
| Share PDF                       | Tap share button, verify share sheet appears                       | 🟥 To Do |
| Delete PDF attachment           | Delete PDF node, verify file and metadata removed                  | 🟥 To Do |
| Import video from Files app     | Tap "Insert Video", select from Files, verify node appears         | 🟥 To Do |
| Import video from Photos app    | Tap "Insert Video", select from Photos, verify node appears        | 🟥 To Do |
| Play video inline               | Tap play button, verify AVKit player plays video                   | 🟥 To Do |
| Video playback controls         | Play/pause, seek, fullscreen, verify controls work                 | 🟥 To Do |
| Share video                     | Tap share button, verify share sheet appears                       | 🟥 To Do |
| Delete video attachment         | Delete video node, verify file and metadata removed                | 🟥 To Do |
| Insert PDF into task            | Same as note PDF insertion, but for task descriptions              | 🟥 To Do |
| Insert video into task          | Same as note video insertion, but for task descriptions            | 🟥 To Do |
| PDF thumbnail displays          | Verify thumbnail loads and displays correctly                      | 🟥 To Do |
| Video thumbnail displays        | Verify thumbnail loads and displays correctly                      | 🟥 To Do |

### Integration Tests (Multi-Instance Sync)

| Test                              | Description                                                           | Status   |
| --------------------------------- | --------------------------------------------------------------------- | -------- |
| PDF sync to second instance       | Add PDF on instance 1, verify appears on instance 2 after sync        | 🟥 To Do |
| Video sync to second instance     | Add video on instance 1, verify appears on instance 2 after sync      | 🟥 To Do |
| Thumbnail sync                    | Verify thumbnails sync along with attachments                         | 🟥 To Do |
| Metadata sync                     | Verify .meta.json syncs and is readable by other instances            | 🟥 To Do |
| Attachment deletion sync          | Delete attachment on instance 1, verify removed on instance 2         | 🟥 To Do |
| Large PDF sync (100MB)            | Sync large PDF between instances, verify completes successfully       | 🟥 To Do |
| Large video sync (500MB+)         | Sync large video between instances, verify completes successfully     | 🟥 To Do |
| Cross-platform sync (Desktop↔iOS) | Add PDF on desktop, verify appears on iOS (and vice versa)            | 🟥 To Do |

---

## Manual Verification

Only include items that CANNOT be automated. For each, explain why automation isn't feasible.

| Check                              | Why Manual?                                                                 | Status   |
| ---------------------------------- | --------------------------------------------------------------------------- | -------- |
| PDF rendering quality              | Subjective assessment - complex PDFs may render differently than expected   | 🟥 To Do |
| Video playback quality/performance | Subjective assessment - depends on codec, resolution, and hardware          | 🟥 To Do |
| Thumbnail visual quality (PDF)     | Automated tests can check existence, not subjective visual quality          | 🟥 To Do |
| Thumbnail visual quality (Video)   | Automated tests can check existence, not subjective visual quality          | 🟥 To Do |
| Export functionality UX            | User should verify exported files are usable outside NoteCove               | 🟥 To Do |
| Large file performance             | User should test with real-world large files (multi-GB videos, 500+ page PDFs) | 🟥 To Do |

---

## Verification Checklist

Before marking feature complete:

- [ ] All unit tests pass
- [ ] All desktop E2E tests pass (Playwright)
- [ ] All iOS UI tests pass (XCUITest)
- [ ] All integration tests pass (multi-instance sync)
- [ ] Manual checks completed (PDF quality, video quality, thumbnails, export UX)
- [ ] CI passes (format, lint, typecheck, test)
- [ ] User has verified the feature works as expected on both desktop and iOS
- [ ] Website documentation is complete with screenshots

---

## Test Data Requirements

The following test files should be created or obtained for testing:

### PDFs
- Small PDF (1-2 pages, < 1MB) - for basic E2E tests
- Multi-page PDF (20-50 pages, 5-10MB) - for pagination testing
- Large PDF (100+ pages, 50-100MB) - for performance testing
- Corrupted PDF - for error handling testing
- PDF with metadata (title, author) - for metadata extraction testing

### Videos
- Short MP4 (5-10 seconds, < 5MB) - for basic E2E tests
- Longer MP4 (1-2 minutes, 20-50MB) - for playback testing
- WebM video - for format support testing
- MOV video (if supported) - for format support testing
- Large video (500MB+) - for sync and performance testing
- Corrupted video - for error handling testing

### Storage
Test files should be placed in:
- `packages/desktop/e2e/fixtures/` (for Playwright tests)
- `packages/ios/NoteCoveUITests/TestData/` (for XCUITests)

---

## Performance Benchmarks

Target performance metrics (to be measured during testing):

| Metric                          | Target                  | Actual | Status |
| ------------------------------- | ----------------------- | ------ | ------ |
| PDF thumbnail generation (1MB)  | < 2 seconds             | TBD    | 🟥     |
| Video thumbnail generation (5MB) | < 3 seconds             | TBD    | 🟥     |
| PDF viewer open time            | < 500ms                 | TBD    | 🟥     |
| Video playback start time       | < 1 second              | TBD    | 🟥     |
| Editor load with 10 PDFs        | < 2 seconds             | TBD    | 🟥     |
| Editor load with 10 videos      | < 2 seconds             | TBD    | 🟥     |
| 100MB PDF sync time (local SD)  | < 10 seconds (copy time) | TBD    | 🟥     |

Note: Sync times over cloud storage will vary based on network speed and cloud provider.

---

## Accessibility Testing

Verify accessibility features work correctly:

- [ ] PDF viewer keyboard navigation (desktop)
- [ ] Video player keyboard controls (desktop)
- [ ] Screen reader announces attachment type and filename
- [ ] Focus indicators on interactive elements
- [ ] Sufficient color contrast for UI elements
- [ ] VoiceOver support on iOS (PDF viewer, video player)

---

## Edge Cases to Test

- [ ] Attachment with very long filename (> 255 chars)
- [ ] Attachment with special characters in filename (emoji, unicode)
- [ ] Attachment with duplicate filename in same note/task
- [ ] Attachment file deleted manually from filesystem (orphaned node)
- [ ] Attachment added while offline (should queue for sync)
- [ ] Multiple attachments added rapidly (concurrent operations)
- [ ] Attachment added to note, note moved to different folder
- [ ] Attachment added to note, note moved to different SD
- [ ] Attachment added during sync conflict
- [ ] Very large video (> 1GB) - verify UI remains responsive during upload

---

## Regression Testing

After implementation, verify existing features still work:

- [ ] Image attachments still work (not broken by changes)
- [ ] Image thumbnail generation still works
- [ ] Image lightbox still works
- [ ] Image export still works
- [ ] Note creation/editing still works
- [ ] Task creation/editing still works
- [ ] Note sync still works
- [ ] Task sync still works
- [ ] Existing migrations don't break
