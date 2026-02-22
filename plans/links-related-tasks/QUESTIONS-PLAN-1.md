# Plan Critique — Questions & Issues

## Critical Issues Found

### 1. Missing step: `resolveLinks` and `resolveLinksBatched` in `resolve-links.ts`

The plan mentions updating `link-extractor.ts` but misses `resolve-links.ts`. This file uses `LINK_PATTERN` to replace `[[uuid]]` with `[[title]]` for snippet display. With the new `[[id|title]]` format, this function's purpose partially overlaps — the title is already embedded. We need to:

- Update `resolveLinks()` to handle the new format (pattern match includes `|title`)
- Decide: should `resolveLinks()` still replace the embedded title with a fresh DB title? Or just strip the brackets for display?

**Recommendation:** `resolveLinks()` should use the embedded title as-is (since it's already there), and only fall back to DB lookup if the title is missing. This simplifies the function significantly.

As the target can get renamed, I'd prefer if we went by the DB normally, only falling back to the in-link title if it's not there. If the link titles are updated in the doc, then the two are equivalent, but definitely more expenseive and probably not worth that.

### 2. Missing step: `extractLinks` must handle new format for backlink tracking

`extractLinks()` is called in 4 places (note-edit-handlers, note-handlers, sd-watcher-callbacks) to populate the `note_links` database table for backlinks. Currently it uses `LINK_PATTERN` which doesn't match the new `|title` format.

Both `LINK_PATTERN` and `LINK_WITH_HEADING_PATTERN` need updating together, plus `extractLinks()` must continue to extract just the noteId (ignoring the title).

This is already partially covered in Step 1.2 but needs to be explicit about `extractLinks` and `LINK_PATTERN` (not just `LINK_WITH_HEADING_PATTERN`).

### 3. Missing step: Task link backlink/reference tracking

Currently there's no `note_links`-style tracking for task links (tasks don't appear in the backlinks system). But with `[[T:id|title]]` in note content, should we also extract task link references? This would enable "which notes reference this task" queries.

**Question for user:** Should we add task link reference tracking to the backlinks system, or defer this?

yes

### 4. `task-slug.ts` — still needed but role changes

The slug system (`task-slug.ts`) is still needed for _display_ (showing `PROJECT-abc` on chips) even though storage uses full IDs. The plan should clarify that `task-slug.ts` is NOT being changed/removed — it's still used for slug generation for display.

### 5. iOS note links already have a separate extension

`packages/shared/src/ios-editor/extensions/inter-note-link.ts` is a separate iOS-specific extension. The plan updates the shared core and desktop extension but doesn't explicitly mention updating the iOS inter-note-link extension for the new `|title` format. This needs to happen in Phase 1 (not Phase 3), since note link format changes are foundational.

### 6. `hasLinks()` function in link-extractor.ts

This function also uses `LINK_PATTERN` and needs updating.

---

## Ordering Issues

### A. TDD ordering in Steps 1.3 and 1.4

Steps 1.3 and 1.4 don't clearly separate RED/GREEN phases. They should write tests first, then implement. Currently they look like implementation-first.

### B. Steps 1.6 and 1.7 (autocomplete) depend on 1.3 and 1.4

This ordering is correct as-is. Good.

### C. iOS note link format change should be in Phase 1, not Phase 3

The iOS inter-note-link extension needs to parse the new `[[noteId|title]]` format. This is a format-level change that belongs in Phase 1, alongside the desktop extension update. Phase 3 is specifically about _task_ links on iOS.

---

## Feedback Loop Assessment

**Good:** Phase 1 gets us to something testable quickly — we can verify the new format works in the desktop editor before moving to move-task or iOS.

**Improvement:** Within Phase 1, we should get the pattern + text-extractor changes working first (Steps 1.1, 1.2, 1.5) before touching editor extensions. This lets us run unit tests to verify format correctness before dealing with TipTap complexity.

---

## Risk Assessment

1. **Pipe character in titles** — What if a task/note title contains `|`? The regex needs to handle this. The title should be everything after the first `|` up to `]]`. Test case needed.
2. **Very long titles** — Titles embedded in `[[T:id|very long title...]]` could make the underlying text extremely long. This is cosmetic (text is hidden by decorations) but worth noting.
3. **Title staleness** — The embedded title is a snapshot at insertion time. If the note/task is renamed, the embedded title becomes stale. The UI shows the live title, but the embedded title in the CRDT content stays old. Is this acceptable?

---

## Design Compliance

### `ADR/storage/format-design.md`

- The format change is to content within notes/tasks, not to the storage directory structure. **No violations.**
- The CRDT content format (Y.XmlFragment) doesn't constrain link syntax. **Compliant.**

### `ADR/testing/README.md`

- Verification strategy correctly identifies unit tests + e2e-playwright + ios-testing. **Compliant.**
