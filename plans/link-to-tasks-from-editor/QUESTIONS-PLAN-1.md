# Plan Critique Questions

## Questions Arising from Plan Review

### 1. Ambiguous Slug Handling

The `task.getBySlug()` API returns `{ task, exactMatch: boolean }`. When `exactMatch` is `false`, what should we display?

Options:

- **A) Show first match with warning indicator** (e.g., "⚠" icon or "~" prefix)
- **B) Show error state** "Ambiguous: multiple tasks match"
- **C) Show first match without any indication** (silent ambiguity)

**Context:** Ambiguity is rare in practice (unique prefix calculation tries to prevent it), but could happen with deleted tasks or edge cases.

### 2. Keyboard Accessibility

Should task links be keyboard navigable?

Options:

- **A) Yes** - Tab to link, Enter to open preview, arrow keys in preview
- **B) Basic** - Tab to link only, Enter opens preview
- **C) Skip for now** - Focus on mouse interaction first

### 3. Print/Export Behavior

When printing a note, how should task links render?

Options:

- **A) Show rendered chip** (same as on screen)
- **B) Show slug + title as plain text** (no chip styling)
- **C) Show raw syntax** `[[T:PROJECT-abc]]`

**Note:** Inter-note links show `[[Note Title]]` format in print currently.

---

## Items Not Requiring Questions (Resolved by Analysis)

### Pattern Conflict - RESOLVED ✓

Verified that `[[T:PROJECT-abc]]` does NOT match `LINK_WITH_HEADING_PATTERN`. The colon character is not in the note ID character classes (UUID, Base32, compact UUID all lack colons). No conflict with inter-note links.

### Cache Cleanup - ADDED TO PLAN

Will add explicit cache cleanup on editor unmount in Step 4.

---

## Suggested Plan Modifications

### Reorder for Faster Feedback Loop

**Current order:**

1. Pattern (shared) → 2. Component → 3. Styles → 4. Extension → 5. Live updates → 6. Register

**Proposed order:**

1. Pattern (shared)
2. Skeleton extension + minimal styles + register (see something working!)
3. Flesh out component
4. Polish styles
5. Live updates
6. Continue...

This gets us to a working (if ugly) decoration by Step 2 instead of Step 6.

### Add Incremental E2E Testing

Instead of all E2E tests in Step 12, write a basic E2E test after Step 6 (register extension) that verifies:

- Type `[[T:slug]]` → chip appears

Then expand this test as features are added.
