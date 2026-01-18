# Feature Implementation Plan: Link to Heading in Note

**Overall Progress:** `0%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Summary

Extend the existing `[[note-id]]` linking system to support `[[note-id#heading-slug]]` syntax, allowing users to link directly to specific headings within notes.

### Key Decisions

| Decision             | Choice                                               |
| -------------------- | ---------------------------------------------------- |
| Format               | `[[note-id#heading-slug]]` (slug from heading text)  |
| Same-note links      | Support `[[#heading-slug]]` shorthand                |
| Duplicate headings   | First match wins                                     |
| Autocomplete         | Two-stage: select note first, then `#` for headings  |
| Heading levels       | All (h1-h6)                                          |
| Autocomplete display | `## Heading Text` (with level indicator)             |
| Navigation           | Scroll to heading + brief visual highlight           |
| Broken headings      | Navigate to note + show toast notification           |
| Render display       | `[[Note Title#Heading Text]]` or `[[#Heading Text]]` |
| Documentation        | Add to website docs (desktop now, iOS future)        |

---

## Tasks

### Phase 1: Core Infrastructure

- [ ] 🟥 **1.1 Extend link pattern regex to support heading fragments**
  - [ ] 🟥 Write tests for new regex pattern (TDD)
  - [ ] 🟥 Update `LINK_PATTERN` in `link-extractor.ts` to capture optional `#heading-slug`
  - [ ] 🟥 Support both `[[note-id#heading]]` and `[[#heading]]` (same-note) formats
  - [ ] 🟥 Add `extractHeadingFromLink()` utility function
  - [ ] 🟥 Add `isSameNoteLink()` utility function
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **1.2 Add heading extraction utility**
  - [ ] 🟥 Write tests for heading extraction (TDD)
  - [ ] 🟥 Create `heading-extractor.ts` in shared package
  - [ ] 🟥 Implement `generateHeadingSlug()` function
  - [ ] 🟥 Implement `extractHeadingsFromProseMirror()` function
  - [ ] 🟥 Return: `{ text: string, level: number, slug: string }[]`
  - [ ] 🟥 Handle duplicate headings (first match wins for slug lookup)
  - [ ] 🟥 Update PLAN.md

### Phase 2: Navigation (Testable Early)

- [ ] 🟥 **2.1 Add heading slug data attribute to rendered headings**
  - [ ] 🟥 Write tests for heading attributes (TDD)
  - [ ] 🟥 Modify heading node rendering to add `data-heading-slug` attribute
  - [ ] 🟥 Ensure slugs are generated consistently with `generateHeadingSlug()`
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **2.2 Extend navigation to handle heading scroll**
  - [ ] 🟥 Write tests for heading navigation (TDD)
  - [ ] 🟥 Modify `onLinkClick` to extract and pass heading slug
  - [ ] 🟥 Update `onNavigateToNote` signature: `(noteId: string, headingSlug?: string) => void`
  - [ ] 🟥 Handle same-note links (`[[#heading]]`) - don't change note, just scroll
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **2.3 Implement scroll-to-heading after note loads**
  - [ ] 🟥 Write tests for scroll behavior (TDD)
  - [ ] 🟥 Add state/ref to track target heading slug during navigation
  - [ ] 🟥 After note loads, find heading element by `[data-heading-slug="..."]`
  - [ ] 🟥 Scroll heading into view with `scrollIntoView({ behavior: 'smooth', block: 'start' })`
  - [ ] 🟥 Override saved scroll position for heading navigation
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **2.4 Add visual highlight effect for target heading**
  - [ ] 🟥 Write tests for highlight effect (TDD)
  - [ ] 🟥 Add CSS keyframes for highlight animation (yellow pulse that fades)
  - [ ] 🟥 Apply `heading-highlight` class to target heading
  - [ ] 🟥 Remove class after animation completes (~2s)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **2.5 Handle broken heading links**
  - [ ] 🟥 Write tests for broken heading handling (TDD)
  - [ ] 🟥 If heading not found in target note, show toast notification
  - [ ] 🟥 Check for existing toast/snackbar system, add if needed
  - [ ] 🟥 Message: "Heading not found in note"
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **2.6 Support double-click (new window) with heading**
  - [ ] 🟥 Write tests for new window heading navigation (TDD)
  - [ ] 🟥 Modify `onLinkDoubleClick` to include heading slug
  - [ ] 🟥 Pass heading in `createWindow` params
  - [ ] 🟥 New window scrolls to heading after load
  - [ ] 🟥 Update PLAN.md

### Phase 3: Link Rendering

- [ ] 🟥 **3.1 Update link decoration to show heading text**
  - [ ] 🟥 Write tests for heading link rendering (TDD)
  - [ ] 🟥 Modify `findAndDecorateLinks()` to parse heading fragment
  - [ ] 🟥 For `[[note-id#heading]]`: display `[[Note Title#Heading Text]]`
  - [ ] 🟥 For `[[#heading]]`: display `[[#Heading Text]]`
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **3.2 Add heading text lookup**
  - [ ] 🟥 Write tests for heading lookup (TDD)
  - [ ] 🟥 Add IPC call to fetch heading text by slug from note
  - [ ] 🟥 Or: fetch note content, extract headings, find matching slug
  - [ ] 🟥 Cache results by `noteId#slug` key
  - [ ] 🟥 Handle not-found case (show slug as fallback)
  - [ ] 🟥 Update PLAN.md

### Phase 4: Autocomplete Enhancement

- [ ] 🟥 **4.1 Add IPC handler for fetching headings from a note**
  - [ ] 🟥 Write tests for IPC handler (TDD)
  - [ ] 🟥 Add `link:getHeadingsForNote(noteId)` IPC handler
  - [ ] 🟥 Handler loads note content, extracts headings using utility
  - [ ] 🟥 Add preload API exposure
  - [ ] 🟥 Add TypeScript types: `{ text: string, level: number, slug: string }`
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.2 Extend autocomplete state machine for heading mode**
  - [ ] 🟥 Write tests for state transitions (TDD)
  - [ ] 🟥 Add state: `{ mode: 'note' | 'heading', selectedNoteId?: string }`
  - [ ] 🟥 When user selects note from list: store `selectedNoteId`, allow typing `#`
  - [ ] 🟥 When `#` typed after note selection: switch to heading mode
  - [ ] 🟥 When in heading mode: fetch and show headings for `selectedNoteId`
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.3 Create heading suggestion list component**
  - [ ] 🟥 Write tests for heading suggestion list (TDD)
  - [ ] 🟥 Create `HeadingSuggestionList.tsx` component
  - [ ] 🟥 Display headings with level indicator: `#` for h1, `##` for h2, etc.
  - [ ] 🟥 Support keyboard navigation (up/down/enter/escape)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.4 Integrate heading autocomplete into InterNoteLink extension**
  - [ ] 🟥 Write integration tests (TDD)
  - [ ] 🟥 Modify suggestion plugin to switch between note/heading modes
  - [ ] 🟥 When heading selected: insert `[[note-id#heading-slug]]`
  - [ ] 🟥 Handle escape: return to note mode or close popup
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.5 Support same-note heading autocomplete**
  - [ ] 🟥 Write tests for same-note autocomplete (TDD)
  - [ ] 🟥 Detect `[[#` pattern (no note ID)
  - [ ] 🟥 Show headings from current note
  - [ ] 🟥 Insert `[[#heading-slug]]` format
  - [ ] 🟥 Update PLAN.md

### Phase 5: Documentation

- [ ] 🟥 **5.1 Update website documentation**
  - [ ] 🟥 Update feature docs to document heading links
  - [ ] 🟥 Add usage examples for both formats
  - [ ] 🟥 Note: desktop feature (iOS future)
  - [ ] 🟥 Update PLAN.md with final status

---

## Deferred Items

(Items moved here only with user approval)

- None

---

## Technical Notes

### Link Pattern Changes

**Current:**

```regex
/\[\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{22})\]\]/gi
```

**New (with heading support):**

```regex
/\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{22}))?(?:#([a-z0-9-]+))?\]\]/gi
```

Capture groups:

- Group 1: Note ID (optional for same-note links)
- Group 2: Heading slug (optional)

Valid formats:

- `[[note-id]]` - link to note (existing)
- `[[note-id#heading]]` - link to heading in another note
- `[[#heading]]` - link to heading in same note

### Slug Generation Algorithm

```typescript
function generateHeadingSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '') // Remove special chars except hyphens
    .replace(/\s+/g, '-') // Replace spaces with hyphens
    .replace(/-+/g, '-') // Collapse multiple hyphens
    .replace(/^-|-$/g, ''); // Trim leading/trailing hyphens
}
```

### Files to Modify

| File                                                                                            | Changes                         |
| ----------------------------------------------------------------------------------------------- | ------------------------------- |
| `packages/shared/src/utils/link-extractor.ts`                                                   | Pattern + new utilities         |
| `packages/shared/src/utils/heading-extractor.ts`                                                | New file                        |
| `packages/desktop/src/main/ipc/handlers/misc-handlers.ts`                                       | IPC handler                     |
| `packages/desktop/src/preload/api/note-api.ts`                                                  | Preload exposure                |
| `packages/desktop/src/renderer/src/components/EditorPanel/extensions/InterNoteLink.ts`          | Core extension changes          |
| `packages/desktop/src/renderer/src/components/EditorPanel/extensions/LinkSuggestionList.tsx`    | State machine                   |
| `packages/desktop/src/renderer/src/components/EditorPanel/extensions/HeadingSuggestionList.tsx` | New component                   |
| `packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx`                     | Navigation + scroll             |
| `packages/desktop/src/renderer/src/components/EditorPanel/useEditorStateRestoration.ts`         | Override for heading nav        |
| `packages/desktop/src/renderer/src/App.tsx`                                                     | Pass heading through navigation |
| `packages/desktop/src/renderer/src/components/EditorPanel/tipTapEditorStyles.ts`                | Highlight animation             |
| `website/features/*.md`                                                                         | Documentation                   |

### Highlight Animation CSS

```css
@keyframes heading-highlight {
  0% {
    background-color: rgba(255, 235, 59, 0.5);
  }
  100% {
    background-color: transparent;
  }
}

.heading-highlight {
  animation: heading-highlight 2s ease-out;
}
```
