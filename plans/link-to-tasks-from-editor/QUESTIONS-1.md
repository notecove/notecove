# Questions for Task Linking Feature

## Relevant Design Documents

### ADRs Reviewed

- **ADR/testing/** - Testing strategies (unit-tests.md, e2e-playwright.md) - will use for verification
- No specific ADR for editor extensions or task linking

### Existing Patterns Referenced

- `InterNoteLink.ts` - Primary reference for widget decoration pattern, async caching, live updates
- `DateChip.ts` - Inline decoration pattern
- `tipTapEditorStyles.ts` - Editor chip/link styling
- `TaskRelationshipsSection/TaskLink.tsx` - Existing task display component (uses state color dot)
- `task-slug.ts` - Task slug formatting utilities

---

## Syntax/Input Questions

### 1. What syntax should users type to create a task link?

Options:

- **A) `[[T:PROJECT-abc]]`** - Explicit task prefix to distinguish from note links
- **B) `[[PROJECT-abc]]`** - Just the task slug (e.g., `[[myproj-abc]]`)
- **C) `{{PROJECT-abc}}`** - Different brackets to distinguish from notes
- \*\*D) Other custom syntax

**Context:** Inter-note links use `[[note-id]]`. Task slugs look like `myproj-abc` or `myproj-abc:defghijklmnopqrs`. We need to avoid ambiguity with note links while keeping the syntax intuitive.

**My recommendation:** Option A (`[[T:PROJECT-abc]]`) - explicit prefix avoids ambiguity with note links and makes intent clear.

Agree with recommendations

### 2. Should we support autocomplete for task links?

Options:

- **A) Yes** - Similar to note autocomplete, search tasks as user types
- **B) No** - User must know the task slug and type it manually
- **C) Later phase** - Implement basic rendering first, add autocomplete in future

**Context:** Inter-note links have full autocomplete with the `[[` trigger. Task autocomplete would need a different trigger or detection logic.

A

---

## Display Questions

### 3. What should the task link chip display?

Your example: `NOTE-tcs | doing | Ability to link to tasks from editors desktop`

Components available from `TaskCache`:

- `projectSlugPrefix` + partial ID → e.g., `NOTE-tcs`
- `stateName` → e.g., "In Progress", "Done", "Open"
- `stateColor` → CSS color for the state
- `title` → Task title
- `priority` → 1-5
- `typeName` → e.g., "Bug", "Feature", "Task"

**Options for display format:**

**A) Slug | State | Title** (your example)

```
NOTE-tcs | doing | Ability to link to tasks...
```

**B) Pill-style with colored state badge**

```
[NOTE-tcs] [■ Doing] Ability to link to tasks...
           ^colored
```

**C) Compact with colored dot (like existing TaskLink component)**

```
● NOTE-tcs  Ability to link to tasks...
^ colored dot
```

**D) Inline chip with state color accent**

```
┌─────────────────────────────────────────────────┐
│ NOTE-tcs │ ■ Doing │ Ability to link to tasks...│
└─────────────────────────────────────────────────┘
        colored border/bg accent from stateColor
```

D

### 4. Should the state text or icon use the stateColor directly, or just accent elements?

Options:

- **A) State text/badge colored with stateColor** (the word "Doing" is colored)
- **B) Only a colored indicator element** (dot, border, or background tint)
- **C) Both** - colored indicator AND tinted background

C

### 5. Should we truncate long task titles?

Options:

- **A) Yes**, with ellipsis and max-width (like link chips, ~300px)
- **B) No**, show full title (could get very long)
- **C) Configurable** (seems over-engineered for now)

A

---

## Interaction Questions

### 6. What should happen when clicking a task link?

Options:

- **A) Navigate to the task** (open in TaskDetailPanel, switch view if needed)
- **B) Navigate to the task's note** (since tasks are notes, open the note editor)
- **C) Single-click does nothing, double-click navigates** (like inter-note links)
- **D) Show a preview popup**, click "Open" to navigate

**Context:** Inter-note links use single-click to navigate. The existing TaskLink component in relationships section also navigates on click.

D

### 7. What about broken/deleted task links?

Options:

- **A) Show error styling** (like broken inter-note links: red, strikethrough)
- **B) Show placeholder text** like `[Task not found]`
- **C) Keep slug but mark as broken** `NOTE-tcs (deleted)`

C

---

## Verification Strategy

Based on the feature characteristics:

1. **Does this involve sync/CRDT?** - No (display-only in editor)
2. **Does this involve cross-machine scenarios?** - No
3. **Does this change storage format?** - No (task slugs are text in content)
4. **Is this primarily a UI feature?** - Yes
5. **Does this affect iOS?** - Not initially (desktop only)

### Recommended Strategies:

| Strategy           | Tests                                          | Why                       |
| ------------------ | ---------------------------------------------- | ------------------------- |
| **Unit tests**     | Slug parsing, decoration finding, cache logic  | Core logic validation     |
| **E2E Playwright** | Link rendering, click navigation, live updates | Full feature verification |

The feature is fully automatable - no manual verification should be needed.

---

## Website Documentation

This is a new feature for desktop only.

**Question:** Should this be added to the feature list on the website (`website/features/tasks-projects.md` or a new `task-links.md`)? It's a relatively small but useful enhancement to the existing task system.

---

## Summary of Key Questions

1. **Syntax:** How should users type task links?
2. **Autocomplete:** Should we support it now, later, or never?
3. **Display format:** Slug | State | Title, or different layout?
4. **State coloring:** Direct color on text, or just accent elements?
5. **Title truncation:** Yes/no/max-width?
6. **Click behavior:** Navigate immediately, double-click, or preview?
7. **Broken links:** How to handle deleted tasks?
8. **Website docs:** Add to feature documentation?
