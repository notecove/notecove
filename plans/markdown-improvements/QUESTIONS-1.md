# Questions and Clarifications - Round 1

Based on my analysis of the codebase, I need clarification on the following items from the feature request:

## 1. [[]] Internote Links on Import

**Current State:** The import system currently only handles standard markdown links `[text](file.md)`, converting them to NoteCove's `[[noteId]]` format. It does NOT support wikilink-style `[[note name]]` syntax in the source markdown.

**Question:** When you say "Markdown import doesn't resolve [[]] internote links," do you mean:

**Option A:** You're importing markdown files that already contain `[[note name]]` wikilink syntax, and they're not being resolved to proper inter-note links in NoteCove?

**Option B:** You're importing markdown files with standard `[text](file.md)` links, and they're not being converted properly?

**Follow-up:** If Option A, how should we resolve the wikilink names to actual note IDs during import? Should we:

- Match against the title of other notes being imported in the same batch?
- Match against filenames (with or without .md extension)?
- Both (try title first, then filename)?
- Create placeholder/broken links for unresolved wikilinks?

A

Match against the title of other notes being imported in the same batch.
Create placeholder/broken links for unresolved wikilinks
Make sure to properly export and import links to a doc with the heading

## 2. Exporting Pin Metadata

**Current State:** The `pinned` boolean field exists on notes but is NOT exported to markdown files. It's treated as UI state rather than content.

**Questions:**

a) What format would you prefer for exporting pin metadata?

- **YAML frontmatter** (most standard): `---\npinned: true\n---\n\n# Note Title...`
- **HTML comment** (less intrusive): `<!-- pinned: true -->\n\n# Note Title...`
- **Separate metadata file**: `Note Title.metadata.json` alongside `Note Title.md`
- **Other?**

Yaml frontmatter

b) Should we also export other metadata fields in the same way?

- Created timestamp?
- Modified timestamp?
- Folder path/hierarchy?
- Or just `pinned` for now?

Yes all.

c) If using frontmatter or comments, should the import process also recognize and restore this metadata when importing markdown files back?

yes

## 3. Including Images in Export

**Current State:** Images ARE exported - they're copied to `{Note Title}_attachments/` folders and referenced in the markdown. However, I need clarification on what's not working.

**Questions:**

a) When you say "markdown export does not include images," do you mean:

- Images aren't being physically copied to the export folder? (They should be)
- Image references in the markdown aren't pointing to the right paths?
- Embedded/base64 images should be used instead of separate files?
- Something else?

Oh, right, a markdown of a single file doesn't reimport images it points at.
So either the way it's imported or exported is broken.

b) Can you provide an example of what's happening vs. what you expect?

in ~/Note\ with\ image.md it references Note\ with\ image_attachments/ec0fec39e15703375040066e48c46fb1.png and when I import the note, the image doesn't come in

I'd expect that the image would show in the note when imported.

## 4. Tags Appearing in Tags Panel on Import

**Current State:** Tags are NOT extracted during import and indexed. The `extractTags` function exists but is never called by the import service. Tags only get indexed when notes are edited/modified after import (when the CRDT update handler runs).

**Question:** This seems straightforward to fix - call `extractTags` on the imported note content and index them during import. Is there anything specific about tag handling you want clarified, or should we simply:

- Extract tags from imported markdown content (matching `#tagname` pattern)
- Index them in the database during import
- Ensure they appear in the tags panel immediately after import?

Just extract them so they work like tags in other notes

## 5. Live Markdown Export

**Current State:** The markdown export functionality exists but is manual - you export notes to a folder via the UI. There's no "live" export that updates as you edit.

**Questions:**

I mentioned live markdown export in the original prompt, but I changed my mind about it. I don't want it any more

## 6. Implementation Priority

Given these are four separate improvements (plus the live export feature), what's the priority order? Should we tackle them as:

1. All in one PR/branch?
2. Separate PRs in a specific order?
3. Some now, some deferred?

## All in one branch

## Summary

Please answer the questions above so I can create an accurate implementation plan. The clearer the requirements, the better the implementation will match your needs.
