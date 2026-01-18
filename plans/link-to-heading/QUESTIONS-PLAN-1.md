# Plan Critique Questions

After reviewing the plan, I have a few clarifications needed:

## 1. Same-Note Heading Links

Should `[[#heading-slug]]` (without note ID) work as a shorthand for linking to a heading within the **current** note?

**Option A**: Yes, support `[[#heading]]` for same-note links

- Common pattern in wikis/documentation
- More convenient for long notes with internal navigation

**Option B (Recommended)**: No, always require note ID

- Simpler implementation
- Less ambiguity
- Can add same-note shorthand later

Which do you prefer?

A

## 2. Duplicate Headings

If a note has multiple headings with identical text (e.g., two `## Example` sections), how should we handle this?

**Option A (Recommended)**: First match wins

- Simpler implementation
- User can rename headings if they need specificity

**Option B**: Generate unique slugs (`example`, `example-1`, `example-2`)

- More precise linking
- But complicates the slug ↔ heading mapping

A

## 3. Autocomplete Note Selection

When user types `[[My Note Title#`, how do we determine which note to show headings for?

**Option A (Recommended)**: Require explicit selection first

- User types `[[`, sees note list
- User clicks/enters to SELECT a note
- Selected note's ID is stored
- User then types `#` to see that note's headings
- If user doesn't select and just types `#`, show nothing or error

**Option B**: Fuzzy match on typed title

- Parse title from `[[Title#` and find matching note
- Risky: what if multiple notes match?

Which approach?

A

## 4. Reorder for Faster Testing?

I recommend reordering the phases to get testable functionality sooner:

**Current order**: Pattern → Autocomplete → Rendering → Navigation

**Proposed order**:

1. Pattern (1.1) + Heading extraction (1.2)
2. Navigation (Phase 4) - test with manually typed links
3. Rendering (Phase 3) - see links properly
4. Autocomplete (Phase 2) + IPC (1.3) - make creation easy

Is this reordering acceptable? It means autocomplete comes last but we can verify the core feature works earlier.

## sounds good

**Please answer these questions so I can finalize the plan.**
