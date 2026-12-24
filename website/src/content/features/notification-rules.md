---
title: 'Notification Rules'
description: 'Desktop OS notifications for task state and type transitions, scoped to CLI and sync-driven changes.'
order: 24
---

NoteCove can alert you with a native desktop notification when a task changes state or type in a way you care about — but only for changes that happened somewhere other than this window. Your own edits never notify you; you already know what you just did.

## What Triggers a Notification

A notification rule names a project and an optional **From** and **To** filter (by state, type, and tags). When a task transitions from not matching **From** to matching **To**, the rule fires.

Rules only fire for:

- **CLI-originated changes** — a task updated via `notecove task change` or another CLI command
- **Sync-originated changes** — a change made on another device or instance, arriving via sync

Rules never fire for changes made in this window's own UI.

## Catch-Up Notifications

Each rule has a **Notify on catch-up** option (off by default). When your instance reconnects after being offline and replays a backlog of changes, rules with this option off stay quiet for that backlog — so reconnecting doesn't flood you with a burst of alerts for things that already happened. Rules with it on will still notify for catch-up changes.

## Coalescing

If several matching changes land within a few seconds of each other, NoteCove combines them into a single notification instead of sending one per task.

## Clicking a Notification

Click a notification to jump straight to the task — NoteCove opens or focuses the right project window and selects the task.

## Managing Rules

Open **Settings → Notifications** to:

- Create, edit, enable/disable, and delete rules
- See a **Recent Notifications** list of matches, even ones you dismissed
- See a **Broken** indicator on any rule whose From/To filter references a state or type that's since been deleted from the project

## Platform Support

| Feature               | Desktop | iOS |
| --------------------- | ------- | --- |
| Notification rules    | Yes     | No  |
| Recent Notifications  | Yes     | No  |
| Broken-rule detection | Yes     | No  |

## Notes

- Notification rules are local to the device they're created on — they are not synced to other instances or devices. A rule only evaluates transitions on the instance where it was created.
