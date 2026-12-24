---
status: active
date: 2026-10-15
tags: [testing, accessibility, a11y, wcag, axe, voiceover, e2e, ios, dynamic-type, xcuitest]
---

# Accessibility Testing (WCAG 2.2 AA)

NoteCove targets WCAG 2.2 AA on desktop, the website (GitHub issue #29) and iOS (NOTE-3x5). The iOS app has its own section at the end of this document. This document describes what is enforced automatically, what is only checked by hand, and the rules new UI must follow.

## When to Use

- Adding or changing any renderer UI (dialogs, panels, popups, lists, drag-and-drop)
- Adding colours to the theme
- Changing the website layout or styles
- Changing any iOS SwiftUI view, the Share extension, widgets, or the iOS editor web bundle (see [iOS](#ios))

## Automated Layers

| Layer                   | Where                                                                     | What it catches                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `jsx-a11y` lint (error) | `packages/desktop/eslint.config.mjs`, runs in `pnpm lint`                 | Missing alt/labels, non-keyboard click handlers, invalid ARIA                                                          |
| Axe audit               | `packages/desktop/e2e/a11y-audit.spec.ts`                                 | Contrast, names, roles on every renderer surface in each theme (strict: any violation fails)                           |
| Keyboard/focus          | `e2e/a11y-keyboard.spec.ts`                                               | No Tab trap, visible focus on every stop, Shift+Tab reverses, dialogs trap and restore focus (WCAG 2.1.1, 2.4.3)       |
| Screen reader tree      | `e2e/a11y-screenreader.spec.ts`                                           | Landmarks, heading outline, dialog names, editor semantics (aria snapshots), kanban regions and Alt+Arrow moves        |
| Zoom/reflow             | `e2e/a11y-zoom.spec.ts`                                                   | No page-level horizontal scroll at 200/400% zoom, narrow pane tabs, text-spacing override (WCAG 1.4.4, 1.4.10, 1.4.12) |
| Component tests         | `*.a11y.test.tsx` next to components                                      | Names, roles, `aria-selected`, live announcements for individual components                                            |
| Website audit           | `pnpm --filter @notecove/website a11y` (`website/scripts/a11y-audit.mjs`) | Axe over every built page                                                                                              |

E2E specs run against the compiled app: rebuild desktop (and shared, if touched) before running them.

## Manual and Prerelease Checks

Real speech output cannot run in CI.

- **VoiceOver (macOS):** `pnpm --filter @notecove/desktop a11y:voiceover` (one-time `npx @guidepup/setup`). It drives the real VoiceOver and checks the folder tree, the open note editor and the Settings dialog. It takes over keyboard and speech, so it is local and opt-in. Never `interact()` into the note editor: VoiceOver treats it as one text entry area and traps the cursor in character-by-character mode.
- **Not automatable, so manual checklist:** task toggles inside the editor, sync start/failure announcements, NVDA (Windows), Narrator (Windows) and Orca (Linux). Run through the main flows with each before a release.

## Rules for New UI

1. Every interactive element is keyboard-operable and has an accessible name. A placeholder is not a name.
2. Dragging needs a non-drag alternative (WCAG 2.5.7). Kanban cards move with Alt+Left/Right.
3. Status changes the user cannot see (counts, moves, suggestions) go through `LiveAnnouncement` (`components/LiveAnnouncement`). Use `severity="status"` (polite) normally and `error` (alert) only for errors.
4. Autocomplete popups are a `listbox` of `option`s with `aria-selected`, plus a `LiveAnnouncement` of the count and the active item (see `MentionAutocomplete`, `EmojiAutocomplete`, `CommentLinkAutocomplete`).
5. Dialog titles use `DialogHeader` so the dialog is named by its heading.
6. Panel titles are h2; sections inside are h3. No h6 titles.
7. Layouts must reflow at 400% zoom (a 320 CSS px viewport). Below 800 CSS px the three panes become tabs.
8. Use theme colours, not literals; contrast is checked by the axe audit in all themes.

## Visible Design Changes From The Audit

- Light theme primary colour darkened from `#2196F3` to `#1565C0` for text/background contrast.
- Status colours were darkened where they failed WCAG contrast (4.5:1 for text).

## Known Limitations

- **Link-preview chip:** the chip renders a `role="link"` inside the editor's own `<a>` (`WebLinkChipPlugin.ts`). Screen readers may announce a nested link. Accepted for now; restructuring the chip is a possible follow-up.
- Empty `listitem`s are reported inside the folder tree library component.
- The comment text field is not a full ARIA combobox (no `aria-activedescendant` / `aria-expanded`); suggestions are announced through a live region instead.
- Kanban cards cannot be reordered within a column by keyboard, only moved between columns. Custom (filter) boards have no keyboard move because cross-column drops are disallowed there.

## iOS

Scope: the main app, the Share extension and the home-screen/lock-screen widget views. App Intents are out of scope. Themes checked: light, dark, Increase Contrast. Text sizes: default and AX5 (largest accessibility size).

### Automated Layers (iOS)

| Layer                  | Where                                                                                              | What it catches                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XCUITest audit matrix  | `NoteCoveUITests/AccessibilityAuditTests.swift`, `scripts/a11y-audit.sh`                           | `performAccessibilityAudit` (contrast, hit region, element description, Dynamic Type, clipped text, traits) per screen in light, dark, light/AX5, Increase Contrast. Takes 15-20 minutes.                       |
| Fixture a11y tests     | `AccessibilityB1`-`B5*Tests.swift` on `AccessibilityFixtureTestCase`                               | Real navigation with seeded data (`--create-test-data`); asserts labels exist on kanban, task detail, editor toolbar, comments, tags, settings, legal; editor web content exposes the textbox and task checkbox |
| Colour contrast tests  | `AccessibleColorsTests`, `WidgetPaletteTests`                                                      | Secondary/tertiary/brand-teal/accent text >= 4.5:1 on every background in each appearance and Increase Contrast; widget text opacities and teal glyphs on the navy gradient                                     |
| Move-target unit tests | `KanbanMoveTargetsTests`                                                                           | The set and order of "Move to <state>" actions (WCAG 2.5.7)                                                                                                                                                     |
| Reduce Motion          | `MotionPreferenceTests`                                                                            | Animations go through `MotionPreference`, which honours Reduce Motion                                                                                                                                           |
| iOS editor (web)       | `packages/shared/src/ios-editor/__tests__/accessibility.test.ts`                                   | Textbox/checkbox ARIA, AA colour tokens in the generated HTML, no px font sizes, 44px checkbox target                                                                                                           |
| iOS comment composer   | `packages/shared/src/ios-editor/__tests__/accessibility.test.ts`, `AccessibilityB2KanbanTaskTests` | Composer page text/border contrast (4.5:1 / 3:1), Dynamic Type units; every toolbar button has a label                                                                                                          |

Run the audit: `packages/ios/scripts/a11y-audit.sh <findings-file>`. It is strict by default: any issue not listed in `AccessibilityAuditSupport.knownIssues` fails the test (`A11Y_STRICT=0` only records). Known issues are `(type, label, reason)` tuples, a reason is mandatory, and suppressed issues are still written to the findings file marked SUPPRESSED. The list covers system glass toolbar items (New Task, New Note, Done), large-title/row text the auditor flags as clipped but which wraps correctly at AX5, and small anti-aliased text reported as 'nearly passed' whose colours are verified by computation in `AccessibleColorsTests`.

`AccessibilityAuditComposerTests` (fixture data, same matrix: `scripts/a11y-audit.sh <findings-file> AccessibilityAuditComposerTests`) audits the screens that host the rich-text comment composer: task detail with the new-comment composer, and the comment panel's thread actions. The task form's labels are suppressed per screen, because the auditor flags a different `.subheadline`/`.headline` row from run to run. The inline reply composer is the same `CommentComposerView` and is not audited separately.

### Rules for New iOS UI

1. Use `.foregroundStyle(.ncSecondary)` / `.ncTertiary` (`Utilities/AccessibleColors.swift`) for de-emphasised TEXT. The system `.secondary` / `.tertiary` are below 4.5:1 for small text. Tint text with `.ncBrandTeal`, never the raw brand teal.
2. Fonts must be text styles (`.body`, `.caption`...), not `.system(size:)`. At accessibility sizes, rows that would clip must wrap or stack (see `EditorSearchPanel`, `TagsRowView`) and titles must not use a fixed `lineLimit`.
3. Interactive controls are at least 44x44pt (`.frame(minWidth: 44, minHeight: 44)` plus `.contentShape`).
4. Icon-only buttons need `.accessibilityLabel`; decorative images need `.accessibilityHidden(true)`; section titles get `.accessibilityAddTraits(.isHeader)`; toggle-like controls report `.isSelected`.
5. Anything draggable needs a non-drag alternative: a context menu entry AND `.accessibilityActions` (see `KanbanTaskCard`, `FolderTreeView`). Reorder lists keep `editMode` active so SwiftUI supplies VoiceOver move actions.
6. Status the user cannot see (suggestions, saved, errors) is posted with `AccessibilityNotification.Announcement`.
7. Animations go through `MotionPreference` so Reduce Motion is honoured.
8. Editor web content: shared markup/CSS in `packages/shared/src/ios-editor` and `scripts/build-ios-editor.mjs`. Rebuild with `pnpm --filter @notecove/shared build:ios-editor` (it copies into the iOS resources) and rebuild shared before desktop if shared sources changed.
9. New widget text colours come from `WidgetPalette` and must keep `WidgetPaletteTests` green.
10. New Swift files must be added to every target that compiles them. The Share and Widget test targets compile the sources directly (for example `AccessibleColors.swift` is in `NoteCoveShare` and `NoteCoveShareTests`).

### Manual Prerelease Checklist (iOS)

Real VoiceOver, Switch Control and Voice Control cannot run in CI. On a physical device before a release:

- **VoiceOver:** walk onboarding, sidebar, note list, open a note and edit it, task detail, Kanban board, settings and the Share extension. Check that each element reads a sensible name, role and state, and that headings rotor navigation works.
- **Custom actions:** on a Kanban card and a folder row, open the VoiceOver actions rotor and confirm "Move to <state>", "Focus on subtree", "Move to Folder", "Move Up", "Move Down" work. XCUIElement cannot read custom actions or hints, so this is manual.
- **Editor:** VoiceOver treats the note editor as one text area; check typing, the task checkbox state announcement and the emoji suggestion announcement.
- **Comment composer (GH #53):** the composer is a web-view textbox (`ios-comment-composer.html`) under a native formatting toolbar. Check that the toolbar reads as one group ("Comment formatting") with Bold/Italic/... state announced, the suggestion bar (@mention, :emoji:, [[note]]) announces its count and each chip is activatable, and Add image opens the picker.
- **Dynamic Type:** set the size to the largest accessibility size and open the main screens, the editor, and the Share extension.
- **Widgets:** lock-screen accessory widgets use system-rendered vibrancy (not measurable by unit tests); check them in light and dark wallpapers.
- **Switch Control and Voice Control:** every control should be reachable and show a voice label ("Show numbers" must label every button).
- **Increase Contrast, Reduce Motion, Bold Text, Button Shapes, Differentiate Without Colour:** toggle each and look for regressions.

### Visible Design Changes (iOS)

- The app accent colour (asset `AccentColor`) is darker in light mode (`#0062CC`) and lighter in dark mode (`#4DA3FF`) for 4.5:1 text contrast, with stronger variants for Increase Contrast.
- Secondary/caption text is slightly darker in light mode and lighter in dark mode than the system default.
- The Save button in the Share extension uses a darker teal in light mode.
- Widget placeholder and preview text is brighter (>= 70% white on the navy background).
- The editor's link blue, placeholder, checked-task green and won't-do red are darker or lighter to reach AA; the task checkbox tap area is larger.

### Known Limitations (iOS)

- **Large navigation titles:** at AX5 the large nav title ("All Notes and Tasks") is truncated by the system. Accepted.
- **Floating sidebar bottom bar:** at AX5 it overlaps list content, which still scrolls.
- **Audit false positives:** the XCUITest audit reports dynamicType / textClipped on system navigation and toolbar items, which scale correctly in screenshots. These are suppressed with reasons in `knownIssues`.
- **Hints and custom actions** are not readable through `XCUIElement`, so they are covered by the manual checklist rather than by tests.
- **Editor viewport:** `user-scalable=no` stays so pinch-zoom does not fight editing; text is resized with Dynamic Type instead.
- **Unreachable UI:** `TagsPanelView` is not used anywhere, and `TagsSheetView` is presented by `NoteListView` only when `showingTagsSheet` is true, which nothing ever sets. Neither can be reached, so neither was audited. Audit them if the tag-filter UI is wired up.
- **Lock-screen widgets:** colours are system-rendered; manual check only.
