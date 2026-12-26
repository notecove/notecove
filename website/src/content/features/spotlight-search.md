---
title: 'Spotlight Search'
order: 25
---

NoteCove notes, tasks, folders, and projects show up in system search — macOS Spotlight and iOS Spotlight/Siri Suggestions — so you can jump straight to them without opening the app first.

## Requirements

| Platform  | Requirement                                                                              |
| --------- | ---------------------------------------------------------------------------------------- |
| **iOS**   | NoteCove iOS app · iOS 18+                                                               |
| **macOS** | NoteCove Desktop running · macOS 15+ · companion app launches automatically with Desktop |

On macOS, the same lightweight companion app (`NoteCoveMacShortcuts`) that powers [Apple Shortcuts & Siri](/docs/features/apple-shortcuts) keeps Spotlight in sync. It launches automatically in the background when Desktop starts — no separate setup required.

## What gets indexed

- Notes
- Tasks
- Folders
- Projects

Each item is kept up to date automatically: create, edit, or delete something, and the change is reflected in system search within moments — on iOS directly, and on macOS via the companion app's live connection to Desktop.

## Opening a result

Tap or click a NoteCove result in Spotlight to jump straight to that note, task, folder, or project in the app.

## Privacy: encrypted and locked storage

By default, content in an [encrypted storage directory](/docs/features/encrypted-storage) is **never** indexed in Spotlight, whether it's locked or unlocked — Spotlight's system-wide index is outside NoteCove's own encryption, so nothing from an encrypted storage location is exposed there unless you choose to opt in.

An opt-in setting lets you include an encrypted storage directory's content in Spotlight while that directory is **unlocked**. As soon as it's locked again, its content is automatically removed from the index. Find this toggle in **Settings → Privacy**, next to Paranoid Mode.

In **Paranoid mode**, this toggle is forced off and can't be changed — paranoid profiles never index encrypted content in Spotlight, regardless of lock state.

## Trash

Moving a note, task, or folder to trash removes it from Spotlight immediately — you don't have to empty the trash first.

## Limitations

- Spotlight indexing covers search and navigation only. Conversational Siri features (asking Siri to summarize or act on your notes in natural language) are not yet available — see [Apple Shortcuts & Siri](/docs/features/apple-shortcuts) for what Siri can do today via Shortcuts actions and phrases.
- It can take a moment for the system Spotlight index to pick up a change after NoteCove hands it off — this is normal OS-level indexing latency, not a NoteCove delay.

## Next Steps

- [Apple Shortcuts & Siri](/docs/features/apple-shortcuts) — automate NoteCove with Shortcuts and Siri phrases
- [Encrypted Storage](/docs/features/encrypted-storage) — how encrypted storage directories work
- [Search](/docs/features/search) — in-app search, including full-text and semantic search
