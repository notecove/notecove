---
status: active
date: 2026-12-30
tags: [architecture, navigation, ui, convention, non-singleton]
---

# Back/Forward Navigation on Non-Singleton Item Displays

## Context

NoteCove's main window has a single per-window, in-memory browser-style
back/forward history (`useNavigationHistory`, see
`packages/desktop/src/renderer/src/hooks/useNavigationHistory.ts`), owned by
`ProjectWindow.tsx`. It tracks a stack of `NavigationEntry` (`{ type, id,
headingId? }`) and exposes `canGoBack` / `canGoForward` / `goBack()` /
`goForward()`.

Every **non-singleton** item type — one where many individually-addressable
instances exist and the user jumps between them (notes, tasks, chat
channels/threads) — has its own detail/content view in the middle pane, and
each one currently wires itself into that shared history stack, rendering
back/forward buttons in its header/breadcrumb:

| Item type             | View component        | Buttons rendered in     |
| --------------------- | --------------------- | ----------------------- |
| note                  | `EditorPanel.tsx`     | `NoteBreadcrumb.tsx`    |
| task                  | `TaskDetailPanel.tsx` | `TaskBreadcrumb.tsx`    |
| chat channel / thread | `ChatChannelView.tsx` | `ChatChannelHeader.tsx` |

This was easy to miss when chat channels (gh#131) were first built — the
initial implementation only wired the channel header's back/forward buttons
partway through the feature, after the omission was noticed by inspection
rather than by a test or a checklist. This ADR exists so the next
non-singleton item type doesn't repeat that gap.

Singleton item types (`folder`, `project`, `virtual-folder`) are explicitly
**out of scope** — there's only one instance per SD, so there's no "previous
item" to go back to. (See `ADR/storage/Storage_Implementation_Tenets.md` for
the singleton vs. non-singleton item-type distinction and naming
convention.) Modal/dialog-based surfaces that aren't part of the middle-pane
navigation stack (e.g. `ReferenceLibraryDialog.tsx`) are also out of scope
unless/until they become a navigable middle-pane view in their own right —
references (a non-singleton item type) don't currently have a middle-pane
detail view at all, so this gap doesn't yet apply to them, but it will the
day one is added.

## Decision

**Every non-singleton item type's primary middle-pane detail view must wire
up back/forward navigation using the existing shared pattern before it ships.**
Treat this the same way `testing/sync-test-guardrails.md` treats new
syncable-entity-type checklists: a required step, not an optional nicety.

### Checklist for a new non-singleton item type's display

1. Add the new type literal to the `NavigationEntry['type']` union in
   `useNavigationHistory.ts`.
2. Call `push({ type, id, headingId? })` on the shared history instance
   (owned by `ProjectWindow.tsx`) whenever the view opens an item of the new
   type — on initial open and on any in-view navigation to a different item
   of that type. `push()` already dedupes identical consecutive entries, so
   no extra guarding is needed.
3. Render two buttons in whichever component is the type's header/breadcrumb:
   - `data-testid="nav-back-button"`, disabled when `!canGoBack`, calling
     `onGoBack`, using MUI's `ArrowBack` icon.
   - `data-testid="nav-forward-button"`, disabled when `!canGoForward`,
     calling `onGoForward`, using MUI's `ArrowForward` icon.
     Match the existing prop names (`canGoBack` / `canGoForward` /
     `onGoBack` / `onGoForward`) and testids exactly — several e2e/unit
     tests already select on `nav-back-button` / `nav-forward-button` and
     assume those names across types.
4. Route the new type's open/select handler through `ProjectWindow.tsx`'s
   `goBack` / `goForward` callbacks the same way notes, tasks, and chat
   channels do (search that file for `historyGoBack` / `historyGoForward`
   for the existing pattern) so the one shared stack, not a parallel one,
   is still the source of truth.
5. Add test coverage asserting back/forward works for the new type —
   mirroring the existing note/task/chat-channel coverage for
   `nav-back-button` / `nav-forward-button`.

## History

- 2026-12-30: Added, prompted by the chat-channel item-type naming fix
  (gh#131) surfacing that this convention had never been written down
  anywhere, only discovered by re-reading the other item types' panels.
