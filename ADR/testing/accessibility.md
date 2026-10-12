---
status: active
date: 2026-10-12
tags: [testing, accessibility, a11y, wcag, axe, voiceover, e2e]
---

# Accessibility Testing (WCAG 2.2 AA)

NoteCove targets WCAG 2.2 AA on desktop and the website (GitHub issue #29). iOS follows in a separate ticket (NOTE-3x5). This document describes what is enforced automatically, what is only checked by hand, and the rules new UI must follow.

## When to Use

- Adding or changing any renderer UI (dialogs, panels, popups, lists, drag-and-drop)
- Adding colours to the theme
- Changing the website layout or styles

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
- iOS is not covered here (NOTE-3x5).
