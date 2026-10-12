---
title: 'Offline-First Sync'
order: 9
---

NoteCove is designed to work perfectly offline, with seamless synchronization when you reconnect.

## Philosophy

### Offline-First Architecture

NoteCove follows the **offline-first** principle:

1. **All data local**: Complete copy of your notes on every device
2. **Full functionality**: All features work without internet
3. **Automatic sync**: Changes sync when connection is available
4. **No blockers**: Never wait for network or servers

This is different from cloud-first apps that require internet connectivity for basic operations.

### Why Offline-First?

**Reliability:**

- Work anywhere (airplane, coffee shop, remote areas)
- No downtime from server issues
- No dependency on third-party services

**Performance:**

- Instant loading and saving
- No network latency
- Fast search and navigation

**Privacy:**

- Your data stays on your devices
- No third-party server access
- You control sync through your own cloud storage

**Ownership:**

- You own your data
- No vendor lock-in
- Export and backup anytime

## How It Works

### Local Storage

NoteCove stores everything locally:

- **SQLite database**: Note metadata, folders, tags, search index
- **CRDT updates**: Sync data for merging changes
- **Configuration**: App preferences and settings

Location on disk:

- macOS: `~/Library/Application Support/NoteCove/`
- Windows: `%APPDATA%\NoteCove\`
- Linux: `~/.config/NoteCove/`

### Cloud Sync

NoteCove syncs through your cloud storage:

1. **You edit** a note on Device A
2. **CRDT update** written to sync folder on disk
3. **Cloud storage** syncs the file (Dropbox, Google Drive, iCloud)
4. **Device B** detects new file
5. **CRDT merge** applies changes to Device B's local database

[Learn more about sync configuration →](/docs/howto/set-up-sync)

### Conflict Resolution

NoteCove uses **CRDTs** (Conflict-free Replicated Data Types) for automatic conflict resolution:

- All edits preserved and merged
- No "last write wins" - all changes kept
- Mathematically guaranteed convergence
- No conflict dialogs or manual resolution

[Learn more about sync configuration →](/docs/howto/set-up-sync)

## Sync Features

### Multi-Device Sync

Use NoteCove on multiple devices:

- **Desktop**: Multiple computers (Mac, Windows, Linux)
- **iOS**: iPhone and iPad (coming soon)
- **Sync folder**: Same cloud folder on all devices
- **Automatic merge**: Changes from all devices merged seamlessly

### Real-Time Updates

Changes appear quickly on other devices:

- **Local network**: Near-instant via file system watching
- **Internet**: Depends on cloud storage sync speed
- **Offline**: Syncs when connection restored
- **Nearby Sync** (macOS): Direct Bluetooth/Wi-Fi peer-to-peer when cloud is unavailable

[Learn more about Nearby Sync →](/docs/features/nearby-sync)

### Selective Content

You can add multiple storage directories to control what syncs where. For example, keep a local-only SD for private notes and a cloud-synced SD for shared content.

## Offline Capabilities

### What Works Offline

Everything works without internet:

✅ Create and edit notes and tasks
✅ Rich text formatting
✅ Organize folders
✅ Kanban boards
✅ Search notes (FTS5)
✅ Multi-window support
✅ Keyboard shortcuts
✅ App preferences

### What Requires Connection

Only cloud sync needs internet:

❌ Syncing changes to other devices
❌ Initial setup of cloud folder
❌ Downloading notes on new device

But even these work eventually - changes queue offline and sync when reconnected.

## Sync Strategies

### Cloud Storage Providers

NoteCove works with popular cloud storage:

**Dropbox:**

- Fast sync
- Cross-platform support

**Google Drive:**

- Large free tier
- Integrates with Google ecosystem
- Desktop sync app required

**iCloud Drive (macOS/iOS):**

- Built into Apple devices
- No extra app needed
- Great for Apple-only users

[Learn more about configuring sync →](/docs/howto/set-up-sync)

## Troubleshooting

### Sync Not Working

**Check:**

1. Cloud storage app is running
2. Sync folder has correct permissions
3. Internet connection (for cloud sync)
4. View activity log for errors

### Slow Sync

**Optimize:**

- Check cloud storage app settings
- Reduce sync frequency
- Close unused devices
- Check network speed

On iCloud:

- On Mac, right click the folder and select "Keep Downloaded"
- On iOS, long press on the folder and select "Keep Downloaded"

### Sync Conflicts

**Note:** CRDTs should prevent conflicts, but if you see issues:

1. Check all devices use same sync folder
2. Verify NoteCove versions match
3. Check activity log for errors
4. Contact support with logs

## Best Practices

### Sync Setup

**Do:**

- Keep cloud storage app updated

**Don't:**

- Delete sync folder manually
- Edit sync data files directly

### Backup

Even with sync, maintain backups:

1. **Regular exports**: Export notes periodically
2. **Separate backup**: Use Time Machine, Backblaze, etc.
3. **Sync folder backup**: Cloud provider usually backs up automatically

### Security

Protect your synced data:

1. **Encryption**: Use [encrypted storage spaces](/docs/features/encrypted-storage) so the provider only sees ciphertext
2. **2FA**: Enable two-factor auth on cloud account
3. **Local encryption**: Use FileVault (Mac) or BitLocker (Windows)
4. **Access control**: Don't share sync folder publicly

## Next Steps

- [Configure sync settings](/docs/howto/set-up-sync)
