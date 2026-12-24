# Emoji System Architecture

**Status:** Active
**Tags:** emoji, shortcodes, autocomplete, rendering, desktop, ios

## Overview

NoteCove supports emoji shortcodes (e.g., `:rocket:`) in task titles. Users can type `:` to trigger an autocomplete popup that searches the emoji registry; the selected emoji is inserted as `:shortcode:` in the title text. When displayed, shortcodes are rendered into their Unicode emoji characters.

Emoji shortcodes are **stored as text** (e.g., `:rocket:`) in the CRDT and database. Rendering is a **display-only transformation** — the raw shortcode is preserved in storage.

## Emoji Registry

The emoji registry is a bundled JSON file (`emojis.json`) containing all supported emojis. The file structure:

```json
{
  "emojis": [
    {
      "shortcode": "rocket",
      "unicode": "🚀",
      "name": "rocket",
      "category": "travel",
      "tags": ["rocket", "launch", "space"]
    }
  ]
}
```

**Bundle path:** iOS and desktop each bundle their own copy.

- **iOS:** `emojis.json` (copied flat to bundle root from `Resources/emojis/unicode/emojis.json` on disk). Access via `Bundle(for: EmojiRendererToken.self).url(forResource: "emojis", withExtension: "json")`.
- **Desktop:** Accessed via the shared `@notecove/shared` package's `EmojiRegistry` which loads the same JSON format.

> **iOS bundle path note:** iOS resources from PBXGroups (yellow folders) are copied **flat** to the bundle root, not preserving directory hierarchy. Always use `forResource: "emojis"` (not `"emojis/unicode/emojis"`).

> **iOS test environment note:** In XCTest, `Bundle.main` is the XCTest runner, not the app bundle. Use `Bundle(for: SomeClassInAppTarget.self)` (a private token class defined alongside the renderer) to reliably locate the app bundle in both app and test contexts.

## Storage Format

**Unicode emojis** are stored as their actual Unicode characters in the title string:

```
"🚀 Implement landing page"
```

**Custom emojis** (blob/image-based, no Unicode representation) are stored as shortcodes:

```
":blobgrinning: Great work"
```

Stored values are synced via CRDT Y.Text as-is. No special encoding is needed.

**Rationale:** Storing the actual Unicode character means the emoji renders correctly in any Unicode-aware context (OS notifications, other apps, copy-paste) without requiring the NoteCove emoji registry. Custom emojis have no Unicode equivalent, so they must remain as shortcodes for `EmojiText` to render them as `<img>` elements.

**Backward compatibility:** Old data stored as `:shortcode:` still renders correctly — `EmojiText` handles both formats.

## Rendering (Display)

Shortcodes are rendered at display time, never stored as Unicode.

### Desktop

`EmojiText` React component renders a shortcode string by replacing `:shortcode:` patterns with their Unicode equivalents via the shared `EmojiRegistry`. Used anywhere a task title is displayed.

### iOS

`EmojiRenderer.render(_ text: String) -> String` static method replaces `:shortcode:` patterns in a string with their Unicode equivalents. Applied at the call site in each view that displays a task title (e.g., `Text(EmojiRenderer.render(task.title))`).

The regex pattern used: `:([^\s:]+):` — matches a colon, one or more non-whitespace/non-colon characters, then a closing colon.

## Autocomplete

Autocomplete is triggered when the user types `:` followed by at least one character. The popup shows matching emojis filtered by the query (prefix matches ranked first). Selecting an emoji inserts `:shortcode:` at the cursor position, replacing the partial `:query` trigger.

### Desktop

`EmojiTextField` is a **contenteditable-based** input (not a plain `<input>`). It supports inline rendering of both unicode emojis (as text characters) and custom/blob emojis (as atomic `<span contenteditable="false"><img/></span>` nodes).

**How it works:**

- Typing `:query` triggers the autocomplete popup (same as before).
- Selecting an emoji inserts it directly into the contenteditable DOM: unicode as a character, custom as an img span.
- Typing `:shortcode:` (with closing colon) also inline-converts immediately.
- The `onChange` callback receives a serialized string: unicode chars are kept as-is, custom emoji spans become `:shortcode:`.
- When the `value` prop changes externally (and the field is not focused), `renderValueToDom` re-populates the DOM, converting known custom emoji shortcodes back into img spans.

Pure utility functions are extracted to `emoji-content-editable-utils.ts` (serialization, deserialization, cursor context, DOM range replacement).

**Blur prevention:** A `onMouseDown={(e) => e.preventDefault()}` on the popup Paper prevents the browser from moving focus away from the contenteditable when the user clicks an emoji option.

Used in:

- `TaskDetailHeader` (task title editing)
- `CreateTaskDialog` (new task title)

### iOS

`EmojiTitleTextField` is a SwiftUI `View` that wraps `TextField` with an `EmojiAutocompleteView` overlay.

**Logic is separated for testability:**

- `EmojiTitleTextFieldLogic` — pure Swift struct with static methods for trigger detection (`emojiQuery(in:cursorPosition:)`) and shortcode insertion (`insertShortcode(_:in:cursorPosition:)`). Fully unit-testable without UI.
- `EmojiAutocompleteView` — SwiftUI grid (5 columns, up to 20 results) for the autocomplete popup.
- `EmojiTitleTextField` — SwiftUI view that wires them together using `TextField.onChange`.

Used in:

- `TaskDetailView` (edit mode title field)
- `CreateTaskView` (new task title field)

## File Index

| File                                                                                          | Platform       | Purpose                                                                              |
| --------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------ |
| `packages/shared/src/emojis/emoji-types.ts`                                                   | Desktop/Shared | Type definitions: `Emoji`, `EmojiPack`, `EmojiCategory`, `EmojiSearchResult`, etc.   |
| `packages/shared/src/emojis/emoji-registry.ts`                                                | Desktop/Shared | `EmojiRegistry` class + singleton: register, lookup, search by shortcode/name/tags   |
| `packages/shared/src/emojis/emoji-loader.ts`                                                  | Desktop/Shared | Loads emojis from emojibase CDN (Node.js context)                                    |
| `packages/shared/src/emojis/emoji-loader-browser.ts`                                          | Desktop/Shared | Loads emojis from URL via `fetch` (renderer context); handles blob→Unicode matching  |
| `packages/shared/src/emojis/emoji-error-handling.ts`                                          | Desktop/Shared | Error handling: logging, fallbacks, image error handler, emoji validation            |
| `packages/shared/src/emojis/emoji-shortcode-replacer.ts`                                      | Desktop/Shared | Plain-text shortcode→Unicode replacer (no React; used for `document.title` etc.)     |
| `packages/shared/src/emojis/scripts/generate-unicode-emoji-data.ts`                           | Build          | Fetches from emojibase, generates bundled `data/unicode/emojis.json`, copies to iOS  |
| `packages/desktop/src/renderer/src/components/EmojiText/EmojiText.tsx`                        | Desktop        | Display component: renders shortcodes as emoji                                       |
| `packages/desktop/src/renderer/src/components/EmojiTextField/EmojiTextField.tsx`              | Desktop        | Input component: contenteditable div with inline emoji + autocomplete                |
| `packages/desktop/src/renderer/src/components/EmojiTextField/emoji-content-editable-utils.ts` | Desktop        | Pure utils: serialize/deserialize contenteditable DOM, cursor context, DOM range ops |
| `packages/desktop/src/renderer/src/components/EditorPanel/EmojiPicker.tsx`                    | Desktop        | Full emoji picker dialog: categories, search, grid; supports Unicode + blob emojis   |
| `packages/desktop/src/renderer/src/components/EditorPanel/EmojiVariantPopover.tsx`            | Desktop        | Skin tone variant popover (right-click on emoji with variants)                       |
| `packages/desktop/src/renderer/src/components/EditorPanel/extensions/Emoji.ts`                | Desktop        | TipTap extension: ProseMirror decorations render shortcodes in editor + autocomplete |
| `packages/desktop/src/renderer/src/components/EditorPanel/extensions/EmojiAutocomplete.tsx`   | Desktop        | Autocomplete popup (reused for both editor and title field)                          |
| `packages/desktop/scripts/download-blob-emojis.js`                                            | Desktop/Build  | Dev script: downloads blob SVG files from GitHub into `public/emojis/blob-emoji/`    |
| `packages/shared/src/ios-editor/extensions/emoji.ts`                                          | iOS/Shared     | TipTap extension for iOS web editor: decoration-based shortcode rendering            |
| `packages/ios/NoteCove/Models/EmojiItem.swift`                                                | iOS            | Swift model struct for emoji items (used in picker and editor)                       |
| `packages/ios/NoteCove/Utilities/EmojiRenderer.swift`                                         | iOS            | Render shortcodes to Unicode in display strings                                      |
| `packages/ios/NoteCove/Utilities/EmojiTitleTextFieldLogic.swift`                              | iOS            | Pure logic: trigger detection + shortcode insertion                                  |
| `packages/ios/NoteCove/Views/EmojiPickerSheet.swift`                                          | iOS            | Full emoji picker sheet: categories, search, grid; iOS equivalent of EmojiPicker     |
| `packages/ios/NoteCove/Views/EmojiTitleTextField.swift`                                       | iOS            | SwiftUI TextField with autocomplete overlay                                          |
| `packages/ios/NoteCove/Views/EmojiAutocompleteView.swift`                                     | iOS            | SwiftUI autocomplete popup grid                                                      |

## Testing

- **Desktop:** Jest unit tests in `EmojiTextField/__tests__/` cover trigger detection, autocomplete display, and shortcode insertion.
- **iOS unit tests:** `EmojiRendererTests` (rendering), `EmojiTitleTextFieldTests` (logic). Both in `NoteCoveTests`.
- Use shortcodes without Unicode variation selectors (U+FE0F) in test assertions — e.g., `:rocket:` → `🚀` instead of `:+1:` → `👍️`. The JSON stores some emojis with variation selectors; Swift's `String.contains` does not normalize these away.
