# Questions - Emoji Display Fix

## Relevant Design Documents

- No ADRs directly address emoji rendering or title display
- The emoji system is documented in `packages/shared/src/emojis/README.md`
- The `Emoji.ts` extension and `EmojiAutocomplete.tsx` are the primary implementation files

## Understanding of the Bugs

### Bug 1 & 2: Emojis don't display properly in note list and titlebar

**Root Cause:** Note titles are extracted from the ProseMirror document as plain `textContent` (in `TipTapEditor.tsx` line 691: `firstLine.textContent.trim()`). This raw text contains emoji shortcodes like `:smile:` rather than the rendered unicode characters. The shortcodes are stored in the database and displayed verbatim in:

- `DraggableNoteItem.tsx` (note list sidebar) - line 127
- `NoteBreadcrumb.tsx` (titlebar breadcrumb) - line 152

**Proposed Fix:** Create a utility function `replaceEmojiShortcodes(text: string): string` in the shared emoji module that converts `:shortcode:` patterns to their unicode equivalents. Use this when displaying titles in the note list and breadcrumb. Custom (non-unicode) emojis would remain as shortcodes in these plain-text contexts (or could be handled with React components).

### Bug 3: Pressing space before trailing emoji space creates duplicate emoji

**Root Cause:** When an emoji is selected via autocomplete, it inserts `:shortcode: ` (with trailing space). The decoration hides the `:shortcode:` text and renders the emoji visually. When the user positions the cursor right after `:shortcode:` (before the trailing space) and presses space, this doesn't trigger a duplicate emoji directly.

I need to investigate this more carefully. The most likely scenario is that the `Suggestion` plugin's `char: ':'` trigger is somehow being activated when the cursor is positioned within or adjacent to an existing shortcode pattern. Pressing space after a `:` character could cause the suggestion to fire and auto-complete.

## Questions

1. **For Bug 3 (duplicate emoji):** Can you describe the exact steps to reproduce? Specifically:
   - Do you type the emoji using autocomplete (e.g., type `:smi` then select from dropdown)?
   - After the emoji appears, where exactly do you place the cursor? (Before the emoji? After the emoji but before the space? Using arrow keys or clicking?)
   - When you press space, does a duplicate of the same emoji appear, or does the autocomplete popup appear?

I can select it using the autocomplete, or type it full out. In the case I type it full out and press space I get the duplication as well. If I autocomplete it, I hit the cursor-left key and hit space and get another copy of the same emoji; I don't get the autocomplete popup again. And I can do this again and again, so after I get the duplicate (by either means), hit arrow-left, and hit space, and I get another.

2. **Custom emojis in titles:** The shortcode-to-unicode conversion will only work for Unicode emojis (since custom emojis require `<img>` tags). For custom emojis (blob emojis, etc.), should we:
   - a) Show the shortcode text (e.g., `:blobwink:`) in the note list/breadcrumb?
   - b) Render an inline `<img>` element for custom emojis in those locations too?

Render inline. At some point when this was originally implemented, it was working, but then broke. So look for breadcrumbs of that.

3. **Website docs:** This is a bug fix for existing emoji functionality. I don't think it warrants addition to the feature list on the website. Agreed?

Agree
