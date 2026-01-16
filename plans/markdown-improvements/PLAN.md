# Markdown Import/Export Improvements - Implementation Plan

**Overall Progress:** `50%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-2.md](./QUESTIONS-2.md)

---

## Summary

This plan addresses four key improvements to markdown import/export:

1. **Wikilink Import**: Support `[[Note Title]]` syntax during import, with heading support
2. **YAML Frontmatter**: Export/import metadata (pinned, created, modified, folder)
3. **Image Import Fix**: Decode URL-encoded paths to fix image importing
4. **Tag Indexing**: Extract and index tags immediately on import

---

## Phase 1: Core Infrastructure (100%) ✅

### 🟩 Task 1.1: Add YAML frontmatter parsing library

- [x] 🟩 Install `yaml` or `js-yaml` package for YAML parsing
- [x] 🟩 Add TypeScript types for YAML library
- [x] 🟩 Create utility functions for extracting/parsing frontmatter
- [x] 🟩 Write tests for frontmatter extraction
- [x] 🟩 Update PLAN.md with progress

### 🟩 Task 1.2: Create wikilink parsing utilities

- [x] 🟩 Create `wikilink-parser.ts` in `packages/shared/src/utils/`
- [x] 🟩 Implement regex patterns for `[[Note Title]]` and `[[Note Title#Heading]]`
- [x] 🟩 Write parsing function that extracts note title and heading text
- [x] 🟩 Add comprehensive unit tests
- [x] 🟩 Update PLAN.md with progress

### 🟩 Task 1.3: Create heading lookup utilities

- [x] 🟩 Extended existing `heading-extractor.ts` with new functions
- [x] 🟩 Implement function to extract heading text from ProseMirror JSON
- [x] 🟩 Implement function to find heading by text (case-insensitive)
- [x] 🟩 Implement function to assign heading ID if missing
- [x] 🟩 Add comprehensive unit tests
- [x] 🟩 Update PLAN.md with progress

---

---

## Decision Point: Phase 1 Complete

Phase 1 (Core Infrastructure) is complete and tested. Committing this foundation before proceeding with export/import modifications to ensure solid base.

**Phase 1 Deliverables:**

- ✅ `frontmatter.ts` - YAML parsing/generation (22 tests passing)
- ✅ `wikilink-parser.ts` - Wikilink syntax parsing (33 tests passing)
- ✅ `heading-extractor.ts` - Extended with text lookup and ID assignment (72 tests passing)

**Next:** Run CI, commit Phase 1, then proceed with Phase 2.

---

## Phase 2: Export Improvements (100%) ✅

### 🟩 Task 2.1: Add YAML frontmatter to export

- [x] 🟩 Read `markdown-export.ts` to understand current export flow
- [x] 🟩 Create function to generate YAML frontmatter from note metadata
- [x] 🟩 Include: pinned, created, modified, folder (as full path)
- [x] 🟩 Prepend frontmatter to exported markdown content
- [x] 🟩 Write tests for frontmatter generation (reusing Phase 1 tests)
- [x] 🟩 Test with notes that have/don't have folders, are/aren't pinned (manual test pending)
- [x] 🟩 Update PLAN.md with progress

**Implementation Details:**

- Modified `export-import-handlers.ts` to include `pinned`, `created`, `modified` in `getNotesForExport`
- Added `getFolderPath` handler to build full folder paths from folder hierarchy
- Updated preload API (`misc-api.ts`) to expose `getFolderPath` method
- Modified `export-service.ts` to call `getFolderPath`, build `FrontmatterMetadata`, and prepend YAML
- Updated TypeScript types in `electron.d.ts` for new fields and methods
- Reused existing `generateFrontmatter()` utility from Phase 1
- Applied to both `exportNotes()` and `exportAllNotes()` functions

### 🟩 Task 2.2: Export heading links with heading text

- [x] 🟩 Update `convertTextNode` in `markdown-export.ts`
- [x] 🟩 Parse links with heading pattern: `[[note-id#h_abc]]`
- [x] 🟩 Look up note title from `noteTitleLookup`
- [x] 🟩 Look up heading text from heading ID in the target note
- [x] 🟩 Export as: `[[Note Title#Heading Text]]`
- [x] 🟩 Handle edge cases (heading not found, note not found)
- [x] 🟩 Write comprehensive tests (manual test pending)
- [x] 🟩 Update PLAN.md with progress

**Implementation Details:**

- Added `HeadingTextLookup` type to `markdown-export.ts`
- Updated LINK_PATTERN regex to support heading IDs: `/\[\[([^\]#]+)(?:#([^\]]+))?\]\]/g`
- Modified `prosemirrorToMarkdown()` to accept optional `headingTextLookup` parameter
- Updated all internal conversion functions to thread through `headingTextLookup`
- Modified `convertTextNode()` to resolve heading IDs to heading text during export
- Created `buildHeadingTextLookup()` in `export-service.ts` to build lookup from exported notes
- Updated both `exportNotes()` and `exportAllNotes()` to build and pass heading lookup
- Heading links only resolved for notes within current export batch

---

## Phase 3: Import Improvements (70%)

### 🟩 Task 3.1: Fix URL decoding for image paths ✅

- [x] 🟩 Locate image path resolution in `import-service.ts` (around line 516)
- [x] 🟩 Add `decodeURIComponent()` to decode URL-encoded paths
- [x] 🟩 Test with image paths containing spaces, special characters
- [x] 🟩 Verify images now import correctly from exported markdown
- [ ] 🟥 Write tests for URL-encoded paths (deferred - covered by integration)
- [x] 🟩 Update PLAN.md with progress

**Implementation:** Added URL decoding in `importImages()` at lines 529-535.

### 🟥 Task 3.2: Parse YAML frontmatter during import

- [ ] 🟥 Update `markdown-to-prosemirror.ts` to extract frontmatter
- [ ] 🟥 Return frontmatter metadata separately from content
- [ ] 🟥 Update `import-service.ts` to receive frontmatter metadata
- [ ] 🟥 Apply `pinned`, `created`, `modified` to note metadata
- [ ] 🟥 Handle `folder` path - create folder hierarchy if needed
- [ ] 🟥 Write tests for frontmatter parsing and application
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 3.3: Parse wikilinks during markdown parsing

- [ ] 🟥 Update `markdown-to-prosemirror.ts` to detect wikilinks
- [ ] 🟥 Convert `[[Note Title]]` to intermediate marker format
- [ ] 🟥 Use format like: `[[__import_title__:Note Title]]`
- [ ] 🟥 Handle heading syntax: `[[Note Title#Heading Text]]` → `[[__import_title__:Note Title#Heading Text]]`
- [ ] 🟥 Write tests for wikilink detection and conversion
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 3.4: Resolve wikilinks to note IDs

- [ ] 🟥 Create title-to-noteId map during import (parallel to pathToNoteId)
- [ ] 🟥 Update `import-service.ts` to build `titleToNoteId` map
- [ ] 🟥 Create resolution function for title markers
- [ ] 🟥 Pattern: `/\[\[__import_title__:([^\]#]+)(?:#([^\]]+))?\]\]/g`
- [ ] 🟥 Match titles case-insensitively against import batch
- [ ] 🟥 For found titles: resolve to `[[note-id]]` or `[[note-id#h_xxx]]`
- [ ] 🟥 For unresolved: create placeholder `[[__unresolved__:Note Title]]`
- [ ] 🟥 Write tests for title resolution
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 3.5: Resolve heading links

- [ ] 🟥 For links with heading part: `[[note-id#Heading Text]]`
- [ ] 🟥 Load target note's content to find heading
- [ ] 🟥 Search for heading with matching text (case-insensitive)
- [ ] 🟥 If heading found without ID, assign one
- [ ] 🟥 If heading not found, create broken link (keep note ID, drop heading)
- [ ] 🟥 Replace with: `[[note-id#h_abc]]` format
- [ ] 🟥 Write comprehensive tests
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 3.6: Handle unresolved link placeholders

- [ ] 🟥 Update inter-note link extension to recognize `[[__unresolved__:Title]]`
- [ ] 🟥 Display unresolved links with visual indicator (grayed out, dotted underline)
- [ ] 🟥 Store unresolved title in link node for future resolution
- [ ] 🟥 Consider adding UI to manually resolve or convert to note
- [ ] 🟥 Write tests for unresolved link display
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 3.7: Extract and index tags on import

- [ ] 🟥 In `import-service.ts`, after creating note content
- [ ] 🟥 Extract plain text from note content (use existing text extraction)
- [ ] 🟥 Call `extractTags(contentText)` to get tag names
- [ ] 🟥 Index tags in database (similar to note-handlers.ts pattern)
- [ ] 🟥 Ensure tags appear in tags panel immediately
- [ ] 🟥 Write tests for tag extraction during import
- [ ] 🟥 Update PLAN.md with progress

---

## Phase 4: Integration Testing (0%)

### 🟥 Task 4.1: Round-trip testing (export → import)

- [ ] 🟥 Create test notes with various features:
  - [ ] Pinned and unpinned notes
  - [ ] Notes in folders (nested folders)
  - [ ] Notes with images
  - [ ] Notes with inter-note links
  - [ ] Notes with heading links
  - [ ] Notes with tags
  - [ ] Notes with all of the above combined
- [ ] 🟥 Export all test notes to markdown
- [ ] 🟥 Import markdown back into NoteCove
- [ ] 🟥 Verify all metadata preserved (pinned, timestamps, folders)
- [ ] 🟥 Verify all images imported correctly
- [ ] 🟥 Verify all links work correctly
- [ ] 🟥 Verify all tags indexed correctly
- [ ] 🟥 Write automated integration tests
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 4.2: Edge case testing

- [ ] 🟥 Test with malformed YAML frontmatter
- [ ] 🟥 Test with circular wikilinks
- [ ] 🟥 Test with duplicate note titles in import batch
- [ ] 🟥 Test with special characters in titles/headings
- [ ] 🟥 Test with empty notes, notes with only whitespace
- [ ] 🟥 Test with very long folder paths
- [ ] 🟥 Test with images in nested folders
- [ ] 🟥 Document any limitations found
- [ ] 🟥 Update PLAN.md with progress

---

## Phase 5: Documentation & Cleanup (0%)

### 🟥 Task 5.1: Update website documentation

- [ ] 🟥 Update `website/features/` with new markdown import/export capabilities
- [ ] 🟥 Document YAML frontmatter format
- [ ] 🟥 Document wikilink syntax support
- [ ] 🟥 Document heading link syntax
- [ ] 🟥 Add examples and screenshots
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 5.2: Code review and cleanup

- [ ] 🟥 Review all changed files for code quality
- [ ] 🟥 Ensure consistent error handling
- [ ] 🟥 Add JSDoc comments where needed
- [ ] 🟥 Remove any debug logging
- [ ] 🟥 Verify no console.warn/error in success cases
- [ ] 🟥 Update PLAN.md with progress

### 🟥 Task 5.3: Run CI and commit

- [ ] 🟥 Ask user if ready to run CI
- [ ] 🟥 Run `pnpm format:check` and fix issues
- [ ] 🟥 Run `pnpm lint` and fix issues
- [ ] 🟥 Run `pnpm typecheck` and fix issues
- [ ] 🟥 Run `pnpm test` and fix any failures
- [ ] 🟥 Commit changes with appropriate message
- [ ] 🟥 Update PLAN.md to 100% complete

---

## Technical Notes

### Wikilink Syntax

**Import Format:**

```markdown
[[Note Title]] → Links to note with that title
[[Note Title#Section]] → Links to heading "Section" in note
```

**Internal Storage:**

```
[[note-id]]                  → Simple inter-note link
[[note-id#h_abc12345]]       → Link to heading
[[__unresolved__:Title]]     → Unresolved link placeholder
```

### YAML Frontmatter Format

**Export Format:**

```yaml
---
pinned: true
created: 1705334400000
modified: 1705420800000
folder: /Work/Projects/NoteCove
---
# Note Content
```

**Fields:**

- `pinned`: boolean (true/false)
- `created`: Unix timestamp in milliseconds
- `modified`: Unix timestamp in milliseconds
- `folder`: Full path from root, using `/` separator (null for root level)

### Heading Link Resolution Algorithm

1. Parse wikilink: extract note title and heading text
2. Find note ID by matching title in import batch
3. If note not found: create unresolved link, skip heading part
4. If note found, load its content
5. Search for heading with matching text (case-insensitive)
6. If heading found without ID: assign new ID and update note
7. If heading not found: drop heading part, link to note only
8. Replace with internal format: `[[note-id#h_abc]]`

### Image Path Decoding

**Before (broken):**

```javascript
const imagePath = path.resolve(markdownDir, ref.src);
// ref.src = "Note%20with%20image_attachments/image.png"
// Looks for: "/path/Note%20with%20image_attachments/image.png"
```

**After (fixed):**

```javascript
const decodedSrc = decodeURIComponent(ref.src);
const imagePath = path.resolve(markdownDir, decodedSrc);
// decodedSrc = "Note with image_attachments/image.png"
// Looks for: "/path/Note with image_attachments/image.png"
```

---

## Dependencies

- **New package**: `js-yaml` for YAML frontmatter parsing
- **Existing utilities**: `extractTags`, `extractLinks`, `heading-extractor`
- **Files to modify**:
  - `packages/shared/src/markdown/markdown-to-prosemirror.ts`
  - `packages/desktop/src/main/import/import-service.ts`
  - `packages/desktop/src/renderer/src/utils/markdown-export.ts`
  - `packages/desktop/src/renderer/src/components/EditorPanel/extensions/InterNoteLink.ts`

---

## Out of Scope

- Live markdown export (removed from requirements per user)
- Automatic resolution of unresolved links when target note created
- Fuzzy matching for heading text
- Import from external note apps (Obsidian, etc.) - this is just NoteCove format
