# Questions - Body Font Family Setting

## Relevant Design Documents

- `packages/shared/src/database/schema.ts` - AppStateKey enum for settings storage
- `packages/desktop/src/renderer/src/components/Settings/AppearanceSettings.tsx` - Desktop appearance settings UI
- `packages/ios/NoteCove/Views/SettingsView.swift` - iOS settings UI
- `packages/desktop/src/renderer/src/components/EditorPanel/tipTapEditorStyles.ts` - Desktop editor styling
- `packages/ios/NoteCove/Views/NoteEditorView.swift` - iOS editor rendering (wrapWithStyles)

## Current Architecture Understanding

### Desktop

- Settings stored in SQLite via `AppStateKey` enum in `schema.ts`
- Appearance settings in `AppearanceSettings.tsx` (Dark Mode toggle + checkbox settings)
- Editor styled via CSS-in-JS in `tipTapEditorStyles.ts`
- Currently no font-family setting exists - uses MUI theme default (Roboto)

### iOS

- Settings stored via `@AppStorage` (UserDefaults)
- Appearance section in `SettingsView.swift` has Theme picker (System/Light/Dark)
- Editor styled via inline CSS in `wrapWithStyles()` function
- Currently hardcoded to: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`

## Questions

### 1. Font Options - What fonts should be available?

I see a few common approaches:

**Option A - System Fonts Only (Recommended)**
Offer a curated list of system fonts that are available cross-platform:

- System Default (current behavior)
- Serif (Georgia, Times New Roman fallback)
- Monospace (SF Mono on Mac, Consolas on Windows, etc.)
- Sans-serif (explicitly choosing system sans)

Pros: Works on all systems, no web font loading
Cons: Limited customization

**Option B - Web Fonts (Google Fonts)**
Offer popular web fonts that get loaded dynamically:

- Inter, Source Sans Pro, Open Sans (sans)
- Merriweather, Lora, Source Serif Pro (serif)
- JetBrains Mono, Fira Code (mono)

Pros: More variety, consistent across systems
Cons: Requires network, increases load time, may not work offline

**Option C - System Font Picker**
Let user type a custom font name from their system:

Pros: Maximum flexibility
Cons: Fragile (fonts may not exist), bad UX, not portable across devices

**Which approach would you like?**

Thinking A for now

### 2. Scope - What text does this affect?

The setting is described as "body font family of the editor". Should it affect:

a) **Only paragraph body text** - Headings keep system font
b) **All editor content** - Body, headings, lists, etc. (excluding code blocks which should stay monospace)
c) **Everything including code blocks** (seems wrong but asking to confirm)

I recommend option (b) - all editor content except code/pre blocks.

agree - B

### 3. Sync across devices?

Currently:

- Desktop stores settings in SQLite (`app_state` table)
- iOS stores settings in UserDefaults (`@AppStorage`)

These are independent - settings don't sync across devices.

Should the font setting:
a) **Not sync** - Each device has its own preference (consistent with current theme behavior)
b) **Sync via CRDT** - Store in SD and sync (more complex, may not be worth it)

I recommend option (a) - don't sync, keep it simple.

Yeah, these are local profile settings, not shared

### 4. Default value?

What should the default be?

- Current behavior (system sans-serif)
- Something specific?

I recommend keeping current behavior as default.

## Agree with recommendation

## Verification Strategy

### Automated Testing

| Strategy            | Tests                                                    | Rationale                 |
| ------------------- | -------------------------------------------------------- | ------------------------- |
| Unit Tests          | Test font setting storage/retrieval (AppStateRepository) | Verify persistence works  |
| Unit Tests          | Test font CSS generation in tipTapEditorStyles           | Verify correct CSS output |
| E2E Tests (Desktop) | Playwright test changing font and verifying editor style | End-to-end behavior       |
| iOS Tests           | XCTest for SettingsView font picker UI                   | iOS settings work         |

### Manual Verification

| Check                                 | Why Manual?                     | Status   |
| ------------------------------------- | ------------------------------- | -------- |
| Visual appearance of each font option | Subjective visual quality check | 🟥 To Do |
| Cross-platform font rendering         | Fonts render differently per OS | 🟥 To Do |

### Questions about Verification

1. For E2E testing on desktop, should I create a specific Playwright test file for appearance settings, or add to existing settings tests?

add to existing settings test - but I would want you to check that the body text appearance follows the font selection

2. For iOS, do you have an existing XCTest pattern for testing settings changes that I should follow?

Not that I'm aware of, you'll have to do something here.
