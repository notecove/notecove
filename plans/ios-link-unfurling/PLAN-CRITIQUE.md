# Plan Critique

## Ordering Analysis ✅

The current ordering is correct:

- Phase A (Paranoid Mode) is independent and addresses security first
- Phase B (Schema) must precede Phase C (Repository) - tables needed first
- Phase C (Repository) must precede Phase E (Integration)
- Phase D (ImageProxy) could run in parallel with B/C but sequential is fine for clarity
- Phase E ties everything together
- Phase F/G are final validation

**No ordering issues found.**

## Feedback Loop ✅

Good checkpoints exist:

1. After Phase A: Can verify Paranoid Mode blocks requests (quick win, security fix complete)
2. After Phase B: Can verify migration runs and tables exist
3. After Phase D: Can test image proxying independently
4. After Phase E: Full integration testable

**Suggestion:** Phase A alone is a shippable improvement. Consider making it a separate PR if the full implementation takes longer than expected.

## Debug Tools ✅

Existing debug infrastructure:

- `OEmbedService` has `NSLog` statements
- iOS editor logs to Swift console
- Tests will validate behavior

**No additional debug tools needed** for this scope.

## Missing Items Found

### 1. Cache Size Limits (Minor)

Desktop doesn't have hard limits on cache size. For iOS with limited storage, we should consider:

- Maximum thumbnail cache size (e.g., 50MB)
- LRU eviction when limit reached

**Recommendation:** Defer to future work. Start without limits, monitor in practice.

### 2. Cache Clearing UI (Deferred)

Desktop has "Clear Cache" button in settings. iOS doesn't have this yet.

**Recommendation:** Already implicitly deferred with "Link Display Preferences UI". Document in Deferred Items.

### 3. Backward Compatibility (Covered)

Existing notes with `oembedUnfurl` nodes use remote thumbnail URLs. After this change, new fetches will use data URLs.

**Analysis:** This is fine - existing nodes will still work (remote URLs display), and on refresh they'll get cached data URLs. No migration needed.

### 4. Database Unavailable Edge Case

First app launch before migration, or migration failure.

**Recommendation:** Add graceful fallback in repository - return nil/empty on database errors, don't crash. Service falls back to network-only behavior.

## Risk Assessment

| Risk                               | Likelihood | Impact | Mitigation                                                 |
| ---------------------------------- | ---------- | ------ | ---------------------------------------------------------- |
| Migration fails                    | Low        | High   | Test migration thoroughly; GRDB handles rollback           |
| Large images cause memory pressure | Medium     | Medium | Set max image size (e.g., 2MB), skip larger                |
| Cache grows unbounded              | Low        | Low    | Defer cleanup to future; iOS will purge app data if needed |
| Slow image fetching                | Medium     | Low    | Already have 10s timeout; async doesn't block UI           |

## Questions Generated

### Question: Maximum Image Size for Proxy

When converting thumbnails to base64, should we skip images larger than a threshold?

**Options:**

- A) No limit - cache whatever we fetch
- B) Skip images > 2MB (reasonable for thumbnails)
- C) Skip images > 500KB (aggressive, may miss some)

**Recommendation:** Option B (2MB limit) - thumbnails shouldn't be huge, but we want to handle most cases.

---

## Updated Plan Items

Based on critique, suggest adding to Step 8 (ImageProxyService):

- Add max image size check (2MB)
- Return nil for oversized images (fallback to remote URL)

And adding to Step 6 (Repository):

- Graceful error handling for database unavailability
