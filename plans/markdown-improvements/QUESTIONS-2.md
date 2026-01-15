# Questions and Clarifications - Round 2

## 1. Image Import Issue - Root Cause Confirmation

Based on my analysis, I believe I found the issue with images not importing:

**The Problem:** When exporting, image paths are URL-encoded:

- Exported markdown: `![alt](Note%20with%20image_attachments/image.png)`
- Actual folder name: `Note with image_attachments` (with spaces)

When importing, the system may not be decoding the URL-encoded path, so it looks for a folder literally named `Note%20with%20image_attachments` instead of `Note with image_attachments`.

**Question:** Can you confirm this is the issue? When you look at the exported markdown file, do the image paths have `%20` or other URL-encoded characters in them?

Confirmed

**Proposed Fix:** Decode URL-encoded paths during image import, or stop URL-encoding them during export (since markdown supports spaces in file paths when properly quoted).

## 2. YAML Frontmatter - Folder Path Format

You want to export folder hierarchy in YAML frontmatter. How should we format folder paths?

**Option A:** Full path from root, using `/` as separator

```yaml
---
folder: /Work/Projects/NoteCove
---
```

**Option B:** Just the immediate parent folder name

```yaml
---
folder: NoteCove
---
```

**Option C:** Array of folder names in hierarchy

```yaml
---
folders: [Work, Projects, NoteCove]
---
```

My recommendation: **Option A** (full path), as it's most portable and unambiguous.

Agree - A

## 3. Heading Links - Export Format

For wikilinks with headings like `[[note-id#h_abc12345]]`, what should the exported markdown look like?

**Option A:** Keep heading ID (technical but accurate)

```markdown
[[Note Title#h_abc12345]]
```

**Option B:** Use heading text (more readable but requires heading lookup)

```markdown
[[Note Title#Section Heading]]
```

**Option C:** Standard markdown link syntax

```markdown
[Section Heading](Note%20Title.md#section-heading)
```

My recommendation: **Option B** for readability, with the heading text properly formatted. On import, we'd need to find/create the matching heading ID.

Agree B

## 4. Heading Links - Import Behavior

When importing wikilinks with headings like `[[Note Title#Section Heading]]`:

a) Should we create heading IDs if they don't exist?

- If the heading "Section Heading" exists but has no ID, assign one?
- If the heading doesn't exist at all, create a broken link or placeholder?

assign if it doesnt have one (it should, but belt and suspenders)

b) How should we handle heading text that doesn't exactly match?

- Case-insensitive matching?
- Fuzzy matching for close matches?
- Exact match only?

My recommendation: Case-insensitive exact match, create broken link if not found.

agree

## 5. Metadata Import - Conflict Resolution

When importing markdown with YAML frontmatter that has metadata (pinned, created, modified, folder):

**Scenario:** A note already exists in NoteCove with the same title but different metadata.

What should happen?

- **Option A:** Skip import (keep existing note)
- **Option B:** Update metadata from imported file (frontmatter wins)
- **Option C:** Ask user for each conflict
- **Option D:** Create duplicate with suffix like "Note Title (2)"

My recommendation: **Option D** (create duplicate) to match current import behavior for duplicate titles.

Agree D

## 6. Wikilink Import - Unresolved Links

When importing `[[Note Title]]` but no note with that title exists in the import batch:

**Option A:** Create a broken/placeholder link that stores the title

```
Could be stored as: [[__unresolved__:Note Title]]
Or shown in editor as: [Note Title] (grayed out or with indicator)
```

**Option B:** Create an empty note with that title

```
Automatically creates "Note Title" as a blank note
```

**Option C:** Convert to plain text

```
Just shows "Note Title" as regular text, no link
```

My recommendation: **Option A** - preserve the link intent but mark it as unresolved. This allows users to create the target note later and have the link automatically work.

## Agree

Please answer these questions so I can finalize the implementation plan.
