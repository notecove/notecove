---
title: 'Chat Channels'
description: 'Threaded, synced chat channels built on the same local-first CRDT storage as your notes and tasks — available on desktop and from the CLI/MCP server.'
order: 25
---

NoteCove includes chat channels: lightweight, threaded message streams that live alongside your notes and tasks, sync the same way (no servers, no accounts), and are fully scriptable from the CLI and MCP server.

**Platform note:** chat channels are currently available on **desktop** only.

## Channels

A channel is a named stream of messages within a Space (SD). Create one from the middle pane's channel browser, or from the CLI:

```bash
notecove channel create "project-updates" --sd my-space
```

Channels appear in the tree-driven middle pane alongside your folders and notes, so switching between notes and chat is just another click.

## Messages

- **Threaded replies**: reply to any message to start a thread, keeping side discussions out of the main flow
- **Reactions**: react to messages with emoji
- **Rich text**: messages support the same formatting, links, and image attachments as note content — sanitized through the same rich-content pipeline used for comments
- **Editing**: edit a message after sending; an "(edited)" marker shows it's been changed, and a stale-state guard prevents an edit from silently clobbering someone else's more recent edit
- **Soft delete and purge**: delete a message to tombstone it in place, or permanently purge a whole channel in two stages (like notes and tasks)

## Task & Note Links, With Delivery Gating

Mention a note or task in a message (`[[...]]`) and it becomes a clickable chip. Because channels sync independently from the items they link to, a message can arrive before the linked item has synced — NoteCove detects this and marks the message **"catching up"** until the referenced item is fully synced, rather than showing a broken or stale link.

## Built for Agents Too

Everything available in the desktop UI is also available from the CLI, so AI agents can participate in channels the same way they work with notes and tasks:

```bash
notecove channel post my-channel-id "Deploy finished, see [[T:abc123|rollout task]]"
notecove channel messages my-channel-id --since <cursor>
```

Polling for new messages uses a durable, per-channel cursor (not an in-memory buffer), so an agent can pick up exactly where it left off even after a restart.

## History & Export

Like notes and tasks, channels keep a full edit history — list, diff, and tag points in a channel's timeline to see what changed and when, including what a message said before it was edited.

Export a channel's transcript for sharing or archiving:

```bash
notecove channel export my-channel-id --format markdown
```

## Sync & Storage

Each channel is its own CRDT document, synced the same conflict-free way as every other item in NoteCove — through your existing cloud-storage sync (Dropbox, iCloud, etc.), with no chat server involved. Channels get the same periodic snapshotting as notes and tasks, so sync stays fast even as a channel's history grows.

## Next Steps

- [Learn about the CLI](/docs/features/cli)
- [Understand offline sync](/docs/features/offline-sync)
- [Note & Task History](/docs/features/history)
