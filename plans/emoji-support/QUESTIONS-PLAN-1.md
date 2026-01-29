# Plan Critique Questions

## 1. Ordering Issues

### Issue: Schema Update Timing

**Problem**: Phase D1 (schema update for user settings) happens very late, but it's a foundational piece that nothing else depends on. It could be done much earlier.

**Recommendation**: Move D1 (schema update) to Phase A, right after A1 (dependencies). This way:

- Migration runs early in development
- If there are migration issues, we discover them early
- Settings infrastructure is ready when we need it in Phase D

**Should I reorder this?**

---

### Issue: Blob Asset Acquisition Timing

**Problem**: B1 (downloading blob emojis) is a time-consuming task that could be done in parallel with Phase A development, or even before implementation starts.

**Options**:

- **Option A**: Do it before Phase A (now, before coding starts)
- **Option B**: Do it in parallel with Phase A (someone downloads while coding happens)
- **Option C**: Keep as-is in Phase B

**Recommendation**: Option A - download and organize blob assets before starting implementation. This is a one-time setup task that doesn't require coding.

**Should I reorder this?**

---

## 2. Feedback Loop & Debug Tools

### Missing: Development Helpers

**Problem**: No explicit debug tools or development helpers mentioned. When emoji rendering doesn't work or autocomplete misbehaves, we need ways to debug.

**Recommended additions**:

1. **Emoji Registry Inspector**
   - Console command: `window.emojiRegistry.listAll()` (Desktop)
   - Console command: `window.emojiRegistry.search('blob')`
   - Logs total emoji count, categories, etc.

2. **Manual Emoji Insertion Test UI**
   - Dev-only button to open emoji picker without typing `:`
   - Keyboard shortcut for picker (Cmd/Ctrl+E)

3. **Emoji Rendering Test Document**
   - Create a test note with all emoji types for visual regression testing
   - Include: Unicode emojis, blob emojis, animated, static, skin tones, etc.

4. **Debug Logging**
   - Log when emoji registry loads
   - Log when emojis are rendered/decorated
   - Log autocomplete triggers and results

**Should I add a section to the plan for debug tooling?**

---

## 3. Missing Items

### A. Error Handling

**Missing**: What happens when:

- Emoji image fails to load (404, network error)?
- WebP not supported (shouldn't happen, but defensive coding)?
- Emoji shortcode not found in registry?

**Recommendation**: Add error handling tasks:

- Fallback to `:shortcode:` text if image fails to load
- Log errors for missing emojis
- Graceful degradation for rendering errors

**Should I add error handling tasks?**

---

### B. Emoji Shortcode Conflicts

**Missing**: What if a blob emoji and Unicode emoji have the same shortcode?

**Example**: `:smile:` could refer to 😊 (Unicode) or a custom blob smile.

**Recommendation**: Define priority/resolution strategy:

- **Option A**: Unicode emojis take priority, blob emojis need unique codes
- **Option B**: User can choose in settings which pack has priority
- **Option C**: Autocomplete shows both with pack indicator ("😊 Unicode", "🎨 Blob")

**My recommendation**: Option C - show both in autocomplete with pack label. Let user choose.

**Should I add this to the plan?**

---

### C. Emoji Rendering in Complex Contexts

**Missing tests**: No mention of testing emojis in:

- Bold/italic/underline text
- Links (can you have emoji in a link?)
- Code blocks/inline code (should emojis render or show as `:code:`?)
- Inside hashtags/mentions (e.g., `#project-:rocket:`)
- Tables, lists, blockquotes

**Recommendation**: Add specific test cases for emoji in complex editor contexts.

**Should I add these test cases?**

---

### D. Performance: Large Emoji Registry

**Missing**: No explicit handling of performance with 10,000+ emojis in registry.

**Concerns**:

- Search performance (substring match across 10k emojis)
- Autocomplete lag
- Memory usage

**Recommendation**: Add performance optimizations:

- Index emojis by first letter of shortcode for faster search
- Limit autocomplete results to 50 (not all matches)
- Debounce search input (already mentioned, good)
- Consider using a Trie data structure for prefix matching

**Should I add performance optimization tasks?**

---

### E. Emoji in Title: Notes List Performance

**Flagged in plan** as a concern, but no specific mitigation.

**Problem**: If 1000 notes have emojis in titles, rendering 1000 notes with embedded images could be slow.

**Recommendations**:

- Lazy load title emoji images (IntersectionObserver)
- Virtualize notes list (only render visible notes)
- Cache rendered title components
- Limit emoji images in title (max 3?)

**Should I add specific performance tasks for title rendering?**

---

## 4. Risk Assessment

### Risk: Minimum iOS Version for WebP

**Risk**: WebP support in iOS requires iOS 14+. What's Notecove's minimum iOS version?

**If minimum is < iOS 14**:

- Need fallback format (PNG?) for older iOS versions
- Or bump minimum iOS version requirement

**Question**: What is Notecove's minimum iOS version? Do we need WebP fallbacks?

---

### Risk: App Size Increase

**Risk**: Blobmoji has 1000+ emoji images. Even compressed WebP could add 10-50 MB.

**Mitigation**: User confirmed "app is like half a gig, extra assets aren't a concern". ✓

---

### Risk: CRDT Collaboration Edge Cases

**Risk**: What if two users:

- Insert same emoji at same position simultaneously?
- One user has animation disabled, other doesn't?
- One platform (Desktop) inserts emoji, other (iOS) receives it?

**Recommendation**: Add specific collaboration tests:

- Multi-user emoji insertion race condition
- Cross-platform emoji rendering (Desktop → iOS, iOS → Desktop)

**Should I add collaboration-specific test cases?**

---

### Risk: Emoji at Boundaries

**Risk**: Edge cases where emoji rendering might break:

- Emoji as first character in document
- Emoji as last character in document
- Emoji at paragraph boundaries
- Emoji in empty document
- Multiple emojis with no space between them (`:smile::wink::blob:`)

**Recommendation**: Add boundary condition tests.

**Should I add boundary test cases?**

---

## 5. Testing Gaps

### A. Emoji in Different Text Contexts

**Missing explicit tests** for:

- Emoji in **bold** text: `**hello :smile: world**`
- Emoji in **italic** text: `*hello :smile: world*`
- Emoji in **code**: Should `:smile:` in code blocks render as text? (Probably yes)
- Emoji in **links**: `[Click :smile: here](url)` - should emoji render in link text?
- Emoji in **strikethrough**: `~~hello :smile: world~~`

**Recommendation**: Add explicit test cases for emoji in formatted text.

**Should I add these?**

---

### B. Copy/Paste Edge Cases

**Plan mentions** copy/paste preserves `:shortcode:`, but missing:

- Copy emoji from external app → paste into Notecove (Unicode emoji)
- Copy emoji from Notecove → paste into Notecove (internal)
- Copy emoji from Notecove → paste into email/Slack/etc.

**Recommendation**: Add specific clipboard test cases.

**Should I add these?**

---

### C. Search Test Cases

**Plan mentions** search finds notes by `:shortcode:`, but missing:

- Search for "smile" finds notes with `:smile:` or `:grin:` (tag/name search)
- Search for emoji Unicode character (paste 😊 in search)
- Search performance with many emoji-rich notes

**Recommendation**: Add detailed search test cases.

**Should I add these?**

---

## 6. Suggested Plan Improvements

### A. Reorganize for Earlier Feedback

**Suggested reordering**:

1. **Phase 0: Pre-Implementation Setup** (NEW)
   - Download blob emoji assets (B1)
   - Create manifests (B3)
   - Schema migration (D1)
   - Set up debug tools

2. **Phase A: Core Unicode Emojis**
   - As currently planned
   - Get something working quickly for feedback

3. **Phase B-D**: As planned

**Benefits**:

- Get time-consuming downloads done first
- Database ready when needed
- Debug tools ready from the start

**Should I reorganize into Phase 0?**

---

### B. Add "Visual Regression Test Document"

**Suggestion**: Create a comprehensive test document with:

- All emoji types (Unicode, blob, animated, static)
- All text formatting contexts (bold, italic, links, etc.)
- All boundary cases (start, end, multiple, etc.)
- Title with emojis
- Comments with emojis

This document serves as:

- Visual regression test (does it look right?)
- Performance test (does it load fast?)
- Collaboration test (does it sync correctly?)

**Should I add a task to create this test document?**

---

### C. Add Performance Benchmarks

**Suggestion**: Add specific performance goals:

- Emoji autocomplete should respond within 100ms
- Emoji picker search should complete within 200ms
- Notes list with 100 emoji-titled notes should render within 1s
- Editor with 100 emojis should maintain 60fps scrolling

**Should I add performance benchmark tasks?**

---

## Summary of Recommended Changes

1. ✅ Move schema update to Phase A (early)
2. ✅ Move blob asset download before Phase A (Phase 0)
3. ✅ Add debug tools section
4. ✅ Add error handling tasks
5. ✅ Add emoji shortcode conflict resolution
6. ✅ Add complex context test cases
7. ✅ Add performance optimization tasks
8. ✅ Add title rendering performance tasks
9. ❓ Clarify minimum iOS version for WebP support
10. ✅ Add collaboration-specific tests
11. ✅ Add boundary condition tests
12. ✅ Add formatted text test cases
13. ✅ Add clipboard edge case tests
14. ✅ Add detailed search test cases
15. ✅ Create Phase 0 for pre-implementation setup
16. ✅ Add visual regression test document task
17. ✅ Add performance benchmark tasks

**Should I proceed with updating PLAN.md with these improvements?**
