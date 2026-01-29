# Questions - Pre-installed Emojis (Scoped Implementation)

## 1. Blob Emoji Asset Acquisition

**Question**: For the Blobmoji assets from https://github.com/C1710/blobmoji:

Should I:

- **Option A**: Download the WebP files from the repo and bundle them with the app?
- **Option B**: Use a specific release/tag version for reproducibility?
- **Option C**: Would you like to review/approve the specific blob emojis before I add them?

**My recommendation**: Download from a specific release tag (for version control), include the most commonly used ~50-100 blob emojis (not all 1000+), and we can expand later if needed.

**Which blobs should I prioritize?**

- All of them?
- Just the most popular ones (smileys, common emotions)?
- A curated subset you specify?

## All of them. It's just easier than trying to cull. the app is like half a gig, the extra assets aren't a concern

## 2. Recently Used Storage Location

**Question**: Where should recently used emoji tracking be persisted?

Options:

- **Option A**: User settings table in database (new column `emoji_recently_used TEXT` as JSON)
- **Option B**: Separate `user_emoji_preferences` table
- **Option C**: Browser localStorage (Desktop only - iOS would need separate approach)
- **Option D**: In-memory only (lost on app restart)

**My recommendation**: Option A (user settings table) - simple, works cross-platform, already has user profile infrastructure.

## A sounds good to me

## 3. Emoji Picker Trigger Location

For the emoji picker button, should it be:

**In editor toolbar?**

- Desktop: Yes (already has formatting toolbar)
- iOS: Yes (EditorFormattingToolbar exists)

**In autocomplete dropdown?**

- When user types `:`, should there be a "Browse all emojis" button at bottom of autocomplete?

**My recommendation**: Both - toolbar button for quick access, autocomplete button for discoverability.

## Both indeed.

## 4. Emoji Size in Different Contexts

**Question**: What size should emojis render as?

- **In editor**: Inline with text (e.g., 1.5em or 20px)?
- **In titles**: Same as text or slightly larger?
- **In autocomplete**: Preview size (e.g., 24px)?
- **In picker grid**: Larger for easy clicking (e.g., 32px)?

**My recommendation**:

- Editor: `1.25em` (slightly larger than text, like Discord)
- Titles: `1em` (same as title text size)
- Autocomplete: `24px` fixed
- Picker: `32px` fixed

## Sounds good to me

## 5. Autocomplete Position and Styling

**Question**: The autocomplete popup for `:emoji:` - should it:

- Use the same autocomplete component as `@mentions` and `#hashtags`?
- Or create a custom emoji-specific autocomplete with grid layout?

**My observation**: Looking at the existing extensions:

- `AtMention.ts` and `Hashtag.ts` use TipTap's suggestion plugin
- They render list items vertically

**For emojis with grid layout (5×4)**:

- Should I extend the existing suggestion system?
- Or create a custom popup component?

**My recommendation**: Create a custom emoji autocomplete component with grid layout, separate from the text-based suggestion system used for mentions/hashtags.

## agree with recommendation

## 6. Skin Tone Variant UI Implementation

**Question**: For Unicode emoji skin tone variants:

- **Trigger**: Long-press (mobile) and right-click (desktop)?
- **UI**: Should it be a small popup/tooltip showing variants?
- **Default**: Should there be a "default skin tone" preference, or always show neutral by default?

**My recommendation**:

- Desktop: Right-click shows variant picker
- iOS: Long-press shows variant picker
- Show variants in a small popover (5 variants in a row)
- No default preference in this phase (always neutral, user picks per use)

## users should be able to have a default skin tone preference.

## 7. Animation Toggle Setting Location

**Question**: You mentioned adding "Disable emoji animations" to settings.

Should this go in:

- **Appearance Settings** tab (existing) - makes sense since it's visual
- **New Emojis tab** (but we're deferring custom emoji management)

**My recommendation**: Add to Appearance Settings tab as a simple toggle.

## appearance settings

## 8. Emojibase Integration Details

**Question**: For the emojibase library:

- Should I use the full dataset or a compact version?
- Which shortcode notation? (e.g., `:smile:` vs `:grinning_face:`)
- Should I include all emoji versions, or filter to widely-supported ones?

**Emojibase provides**:

- `emojibase-data` - Full emoji data with metadata
- `emojibase-legacy` - Older emoji sets
- Multiple shortcode formats: Emojibase (primary), GitHub, Discord, etc.

**My recommendation**:

- Use `emojibase-data/en/compact.json` (smaller, has essentials)
- Support multiple shortcode aliases (`:smile:`, `:grinning:`, etc.)
- Include all Unicode 15.0 emojis (modern but widely supported)

Go with the full dataset, but otherwise, agree

---

## 9. Comment Context Clarification

**Question**: You said emojis should work in "comment text only - reactions enhancement deferred".

Does this mean:

- ✅ Users can type `:emoji:` in comment text content
- ❌ Don't change the existing reaction picker (keep the 6 hard-coded reactions)
- ❌ Don't add custom blob emojis to reactions

**Confirm this is correct?**

## I made a mistake. I want them both on comment and as reactions

## 10. Title Rendering for Custom Emojis

**Question**: For note titles with blob emojis:

Currently titles are extracted as plain text from the first paragraph. If a user types `:blobwink:` in their title:

- Should it render as an image in the notes list?
- Or should titles only support Unicode emojis (rendered as text)?
- Or should `:blobwink:` stay as text in titles?

**Considerations**:

- Titles are shown in notes list (performance concern with many images)
- Title search should work (text search for `:blobwink:`)
- Markdown/text export should work

**My recommendation**: Render emojis in titles as images (consistent with editor), but ensure text search still works by keeping the `:shortcode:` in the database.

## agree

## 11. iOS Bundle Resources

**Question**: For iOS, blob emoji WebP files need to be bundled in the Xcode project.

Should they go in:

- Main app bundle
- Asset catalog
- Resources folder copied to bundle

**My recommendation**: Resources folder that gets copied to bundle, same structure as Desktop's public folder for consistency.

## sounds good

## 12. Progressive Enhancement / Phasing

**Question**: Should I implement this in phases?

**Suggested phases**:

1. **Phase A**: Unicode emojis only (emojibase) - proves the extension works
2. **Phase B**: Add blob emoji packs
3. **Phase C**: Emoji picker UI
4. **Phase D**: Recently used tracking

Or implement all at once?

**My recommendation**: Implement in phases for iterative testing. After each phase, we can test and adjust before adding complexity.

## agree

## 13. Website Documentation

**Question**: Should this be documented on the website?

- New feature worth announcing?
- Which platforms? (Desktop ✅, iOS ✅, Android ❌)
- Should I add to feature list, or wait until custom emoji management (Phase 2)?

**My recommendation**: Document after Phase 1 is complete as "Built-in Emoji Support" with a note that custom emoji packs are coming later.

## agree

## Summary of Key Decisions Needed

1. **Blob emoji selection**: All or curated subset?
2. **Recently used storage**: User settings table column?
3. **Emoji sizes**: Approve recommended sizes?
4. **Autocomplete**: Custom grid component or extend existing?
5. **Skin tone UI**: Confirm right-click/long-press approach?
6. **Animation toggle**: Appearance settings tab?
7. **Emojibase config**: Compact data, Unicode 15.0, multiple aliases?
8. **Comment reactions**: Confirm not changing existing reactions picker?
9. **Title rendering**: Render blob emojis as images?
10. **iOS bundle**: Confirm resources folder approach?
11. **Phased implementation**: Approve phased approach?
12. **Website docs**: Add after Phase 1 complete?
