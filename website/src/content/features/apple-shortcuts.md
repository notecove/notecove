---
title: 'Apple Shortcuts & Siri'
order: 19
---

NoteCove integrates with Apple Shortcuts and Siri on iOS, letting you create notes, search your library, manage folders, and control pinning — all without opening the app.

> **iOS only.** Apple Shortcuts integration requires the NoteCove iOS app running on iOS 17 or later.

## What you can do

### Notes

| Action                | Shortcut action         | Siri phrase                 |
| --------------------- | ----------------------- | --------------------------- |
| Create a note         | **Create Note**         | "Create a note in NoteCove" |
| Find notes by keyword | **Find Notes**          | "Find notes in NoteCove"    |
| Open a specific note  | **Show Note**           | —                           |
| Read note content     | **Get Note Content**    | —                           |
| Append text to a note | **Append to Note**      | —                           |
| Replace note content  | **Edit Note**           | —                           |
| Delete a note         | **Delete Note**         | —                           |
| Move to a folder      | **Move Note to Folder** | —                           |
| Pin or unpin          | **Pin Note**            | —                           |

### Folders

| Action          | Shortcut action   |
| --------------- | ----------------- |
| Create a folder | **Create Folder** |
| Find folders    | **Find Folders**  |
| Open a folder   | **Open Folder**   |
| Rename a folder | **Rename Folder** |
| Delete a folder | **Delete Folder** |

## Quick-start with Siri

Two shortcuts are pre-configured for use with Siri and the Shortcuts app:

- **"Create a note in NoteCove"** — prompts for a title, creates the note in your active storage location, and returns the new note.
- **"Find notes in NoteCove"** (also: "Search notes in NoteCove") — returns a list of notes matching your search term.

## Building automations

All 14 actions are available in the **Shortcuts** app under the NoteCove section. You can chain them with other actions — for example:

- Capture the current Safari page title → Create Note with that title
- Get clipboard content → Append to Note
- Morning reminder → Find Notes tagged "today"

## Content formats

When creating or editing note content, you can choose between:

- **Plain text** — simple unformatted text, appended or inserted as-is
- **Markdown** — headings, bold, lists, and links are rendered in the editor

## Storage locations

If you have multiple storage locations (Dropbox, iCloud, etc.), actions that create new content default to your **active** storage location. You can specify a different location by passing a folder that belongs to it.

Cross-location moves are not supported — a note can only be moved to a folder within the same storage location.

## Tips

- Use **Find Notes** followed by **Show Note** to open a specific note by search result.
- The **Append to Note** action is ideal for quick capture: combine it with the iOS Share Sheet to send web content directly into a running note.
- **Pin Note** works great as part of a "mark for review" shortcut — find the note, then pin it.
