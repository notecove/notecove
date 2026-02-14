# Plan Critique - Round 1

## Design Document Compliance Audit

I've re-read the relevant ADRs. Here are the compliance findings:

### ✅ Compliant Items

1. **Attachment Storage Location**: Plan correctly uses co-located storage at `{SD}/notes/{first}/{second}/{noteId}/attachments/` and `{SD}/tasks/{first}/{second}/{taskId}/attachments/` (matches ADR/storage/format-design.md)

2. **Attachment ID Format**: Plan uses 26-character Crockford base32 IDs (matches ADR/storage/format-design.md)

3. **Sharding Convention**: Plan follows two-level sharding with single characters (matches ADR/storage/format-design.md)

4. **Thumbnail Storage**: Plan stores thumbnails as `{attachmentId}_thumb.jpg` alongside attachments (reasonable extension, not explicitly documented)

### ❌ Violations / Missing Items

#### 1. **Activity Log Entries for Attachments (CRITICAL)**

**Finding**: ADR/storage/sync-coordination.md specifies that media attachments must write activity log entries:

```
media-note|{noteId}|{attachmentId}
media-task|{taskId}|{attachmentId}
```

**Impact**: Without activity log entries, other instances won't know to sync new attachments.

**Fix Required**: Add to plan:

- When PDF is added: Write activity log entry `media-note|{noteId}|{attachmentId}`
- When video is added: Write activity log entry (same format)
- When attachment is deleted: Need to handle activity log (TBD - how are deletions tracked?)

**Plan Location**: Should be in Phase 2.1 (PDF Storage Service) and Phase 3.1 (Video Storage Service)

#### 2. **Attachment Deletion Handling**

**Finding**: Plan mentions "Delete attachment file, thumbnail, metadata, database record" but doesn't specify:

- Do we write a deletion log entry?
- Do we remove the activity log entry?
- What if attachment is referenced in CRDT but file is missing?

**Fix Required**: Clarify attachment deletion protocol:

- When attachment node is deleted from editor, what happens to files?
- Immediate deletion vs. garbage collection?
- Activity log handling for deletions?

**Plan Location**: Add new section in Phase 8 (Testing) or separate cleanup phase

#### 3. **Attachment Cleanup on Note/Task Deletion**

**Finding**: Plan doesn't address what happens to attachments when parent note/task is deleted.

**Fix Required**:

- When note is deleted, delete all attachments in `{noteId}/attachments/`
- When task is deleted, delete all attachments in `{taskId}/attachments/`
- Should be part of existing note/task deletion logic

**Plan Location**: Add to Phase 2 and Phase 3 (or verify this is already handled by existing deletion code)

#### 4. **Metadata File Format Not Documented in ADR**

**Finding**: Plan updates `.meta.json` format to include extended fields (pageCount, duration, etc.), but this isn't documented in ADR/storage/supplemental.md.

**Fix Required**: Add documentation task in Phase 9.1 to update ADR/storage/supplemental.md with the new metadata format.

**Plan Location**: Already in Phase 9.1, but needs to be more specific about updating supplemental.md

#### 5. **Legacy Ordinal-Based Attachment IDs**

**Finding**: ADR/storage/sync-coordination.md mentions legacy ordinal-based IDs (0, 1, 2...) are still supported for backward compatibility.

**Impact**: Current images might use ordinal IDs. Migration needs to handle both formats.

**Fix Required**: Verify migration handles both ID formats, or document that new attachments always use base32 IDs.

**Plan Location**: Add to Phase 1.2 (Database Schema Migration)

---

## Ordering & Feedback Loop Issues

### Issue 1: Testing Comes Too Late

**Problem**: Phase 8 bundles all E2E testing at the end. We won't have interactive feedback until all desktop and iOS work is done.

**Recommendation**:

- Write E2E tests incrementally alongside implementation
- Phase 2.6 (PDF File Picker) should include E2E test for full PDF insertion flow
- Phase 3.6 (Video File Picker) should include E2E test for full video insertion flow

**Impact**: Low - This is more about workflow. TDD purists would prefer tests first, but given the exploratory nature of UI work, tests-alongside is acceptable.

### Issue 2: iOS Comes After Desktop (Feedback Loop)

**Problem**: We won't discover iOS-specific issues until Phase 5-6, after all desktop work is done.

**Recommendation**: Consider alternating platforms:

- Phase 2: Desktop PDF
- Phase 3: iOS PDF (while desktop PDF is fresh in mind)
- Phase 4: Desktop Video
- Phase 5: iOS Video
- Phase 6: Task Support

**Impact**: Medium - Current ordering is fine for learning from desktop first, but could delay iOS-specific discoveries.

**Decision**: Keep current ordering (desktop first). The "learn from desktop" benefit outweighs the delayed iOS feedback.

### Issue 3: No Debug Tools Planned

**Problem**: No debug tools for inspecting attachment metadata, triggering thumbnail regeneration, or diagnosing sync issues.

**Recommendation**: Add debug tools phase (or defer to future):

- Admin panel to list all attachments in an SD
- Button to regenerate thumbnails for an attachment
- View attachment metadata (.meta.json contents)
- View activity log entries for a note/task

**Impact**: Low - Can be deferred. Developers can manually inspect filesystem and database.

**Decision**: Defer debug tools to future enhancement. Not critical for MVP.

## !! no add tools to the plan

## Missing Items

### 1. Attachment Reference in CRDT

**Question**: How are attachments referenced in the note/task CRDT?

**Current Understanding**:

- Images are stored as TipTap nodes with `imageId` and `sdId` attributes
- PDFs and videos would similarly be TipTap nodes with `attachmentId` and `sdId` attributes

**Missing**:

- What if CRDT references an attachment that doesn't exist (file deleted manually)?
- Should we validate attachment existence when loading notes?
- Error handling in TipTap node view when attachment is missing?

**Fix**: Add error handling in Phase 2.5 and 3.5 (TipTap extensions) for missing attachments.

### 2. Concurrent Attachment Operations

**Question**: What happens if two instances add different attachments concurrently to the same note?

**Understanding**:

- Each attachment gets a unique base32 ID
- CRDT will merge both insertions
- Activity log will have two `media-note|{noteId}|{attachmentId}` entries
- Both files will sync

**Validation**: This should work correctly with current architecture. No special handling needed.

### 3. Attachment Moving Between Notes

**Question**: What if a user cuts an attachment from Note A and pastes into Note B?

**Understanding**:

- TipTap will remove the node from Note A and insert into Note B
- Attachment file stays in Note A's attachments directory
- Note B references attachment in Note A's directory (cross-note reference)

**Problem**: This could lead to dangling references if Note A is deleted.

**Fix Options**:

- A) Copy attachment file to Note B's directory on paste (duplication)
- B) Don't allow cut/paste of attachments (only delete/re-insert)
- C) Implement reference counting and garbage collection (complex)

**Recommendation**: Option B for MVP - Disable cut/paste for attachment nodes. Only allow delete and re-insert.

**Plan Location**: Add to Phase 2.5 and 3.5 (TipTap extensions) - disable drag-and-drop between notes.

Disagree - A, copy the attachment

### 4. Mobile Network Considerations (iOS)

**Question**: What happens if user adds a large video (500MB) while on cellular network?

**Understanding**:

- Video is saved locally to `{SD}/attachments/`
- If SD is backed by iCloud Drive, iCloud will sync in background
- iCloud handles cellular vs WiFi decisions

**Validation**: No special handling needed. This is iCloud Drive's responsibility.

---

## Risk Assessment

### High Risk Items

1. **Video Thumbnail Generation Without ffmpeg**
   - Risk: May not find suitable library
   - Mitigation: Research `@ffmpeg/ffmpeg` (WASM) as primary candidate, fall back to canvas-based extraction
   - Plan Status: ✅ Noted in Phase 3.2

2. **Large File Sync Performance**
   - Risk: 500MB video takes a long time to sync, UI may freeze
   - Mitigation: Activity log only references file, actual sync is cloud provider's job (async)
   - Plan Status: ✅ Performance testing in Phase 8.5

3. **Database Migration of Existing Images**
   - Risk: Breaking existing image attachments when renaming table
   - Mitigation: Careful migration with up/down tests
   - Plan Status: ✅ Migration testing in Phase 1.2

### Medium Risk Items

1. **PDF Rendering Library Compatibility**
   - Risk: `react-pdf` may not render complex PDFs correctly
   - Mitigation: Test with variety of PDFs, fall back to external viewer if needed
   - Plan Status: ✅ Error handling in Phase 2.4, edge cases in Phase 8.4

2. **iOS Video Import from Photos**
   - Risk: `PHPickerViewController` may export videos in incompatible format
   - Mitigation: Use transcoding if needed, or accept limited formats
   - Plan Status: ⚠️ Not explicitly addressed - ADD to Phase 6.4

### Low Risk Items

1. **Metadata Extraction Failures**
   - Risk: Corrupted PDF/video may crash metadata extraction
   - Mitigation: Try/catch with graceful fallback
   - Plan Status: ✅ Error handling in Phase 2.1 and 3.1

---

## Additional Tests Needed

Based on risk assessment, add these tests:

1. **Migration Tests** (Phase 1.2):
   - Test migration with 1000 existing images
   - Test migration rollback (down migration)
   - Test migration with corrupted image records

2. **Video Transcoding Test** (Phase 6.4 - iOS):
   - Import HEVC video from Photos app
   - Verify it plays on desktop (may need transcoding)

3. **Activity Log Verification** (Phase 8.3):
   - Verify `media-note|{noteId}|{attachmentId}` written on PDF add
   - Verify `media-task|{taskId}|{attachmentId}` written on video add
   - Verify other instance reads activity log and syncs attachment

---

## Recommendations

### Critical Fixes Required Before Implementation

1. **Add Activity Log Writing** to Phase 2.1, 2.3, 3.1, 3.3
   - Write `media-note|{noteId}|{attachmentId}` when PDF/video added
   - Write `media-task|{taskId}|{attachmentId}` when PDF/video added to task

2. **Add Attachment Deletion Protocol**
   - Define what happens when attachment node is deleted
   - Define what happens when parent note/task is deleted
   - Add to plan as separate section or in Phase 2/3

3. **Disable Cut/Paste Between Notes** in Phase 2.5, 3.5
   - Prevent cross-note attachment references
   - Only allow delete and re-insert

4. **Add iOS Video Transcoding Handling** in Phase 6.4
   - Handle HEVC and other iOS-specific formats
   - Transcode or limit import to compatible formats

### Optional Improvements

1. **Reorder Tests Throughout Implementation** (instead of Phase 8 only)
   - Write E2E tests in Phase 2.6 and 3.6
   - Update plan status accordingly

2. **Update ADR Documentation Task** in Phase 9.1
   - Be more specific about updating ADR/storage/supplemental.md
   - Document new metadata format and activity log entries

3. **Add Debug Tools** (Defer to Future)
   - Not critical for MVP
   - Can be added in follow-up feature

---

## Summary of Required Changes to PLAN.md

1. ✅ **Phase 1.2**: Add note about handling legacy ordinal-based attachment IDs
2. ✅ **Phase 2.1**: Add "Write activity log entry" step
3. ✅ **Phase 2.3**: Add activity log writing to IPC handlers
4. ✅ **Phase 2.5**: Add "Disable cut/paste between notes" step
5. ✅ **Phase 3.1**: Add "Write activity log entry" step
6. ✅ **Phase 3.3**: Add activity log writing to IPC handlers
7. ✅ **Phase 3.5**: Add "Disable cut/paste between notes" step
8. ✅ **New Section**: Add "Attachment Deletion Protocol" (between Phase 3 and 4)
9. ✅ **Phase 6.4**: Add iOS video transcoding handling
10. ✅ **Phase 8.3**: Add activity log verification tests
11. ✅ **Phase 9.1**: Be more specific about ADR updates

Once these changes are made, the plan will be fully compliant with ADRs and ready for implementation.
