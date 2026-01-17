# Storage Migration Guide

This guide explains how to migrate your NoteCove storage directory to the new storage format with improved performance and scalability features.

## What's New in the Updated Storage Format

The updated storage format includes:

- **Sharded Directory Structure**: Notes and tasks organized into subdirectories for better filesystem performance
- **Separated Task Storage**: Tasks stored separately from notes for independent sync
- **Ordinal-Based Media**: Simplified media attachment system with sequential numbering
- **Base32 IDs**: Lowercase, human-readable identifiers throughout
- **Enhanced Sync Coordination**: Activity and deletion logs for efficient cross-instance sync

## When to Migrate

::: warning IMPORTANT
You must migrate your storage directory **before** upgrading to NoteCove v0.3.0 or later.
:::

### Migration Timeline

1. **Backup your data** (see below)
2. **Close all NoteCove instances** on all devices
3. **Run the migration tool** on ONE device only
4. **Verify migration succeeded** (see verification steps)
5. **Wait for cloud sync** to complete
6. **Upgrade all devices** to the new version

## Backup Requirements

::: danger CRITICAL
**Always backup your storage directory before migration!**

Migration is a one-way process. If something goes wrong, your only recovery option is restoring from backup.
:::

### Backup Steps

1. **Close NoteCove** on all devices
2. **Locate your storage directory**:
   - macOS: Typically in `~/Documents/NoteCove/` or iCloud Drive
   - Windows: Typically in `Documents\NoteCove\`
   - Linux: Typically in `~/Documents/NoteCove/`
3. **Copy the entire directory** to a safe location:

   ```bash
   # macOS/Linux
   cp -R ~/Documents/NoteCove ~/Backups/NoteCove-backup-$(date +%Y%m%d)

   # Windows (PowerShell)
   Copy-Item -Path "$env:USERPROFILE\Documents\NoteCove" -Destination "$env:USERPROFILE\Backups\NoteCove-backup-$(Get-Date -Format yyyyMMdd)" -Recurse
   ```

4. **Verify backup size** matches original
5. **Keep backup for at least 30 days** after successful migration

## Running the Migration

### Using the CLI Migration Tool

The migration tool is included with NoteCove v0.3.0+:

```bash
# Show help
notecove-migrate --help

# Dry run (shows what would happen without making changes)
notecove-migrate --sd-path /path/to/storage-directory --dry-run

# Run migration (for real)
notecove-migrate --sd-path /path/to/storage-directory

# Verbose output
notecove-migrate --sd-path /path/to/storage-directory --verbose
```

### Migration Phases

The tool runs through several phases:

1. **ID Mapping**: Creates mapping from old IDs to new Base32 IDs
2. **Note Migration**: Renames note directories and updates metadata
3. **Folder Migration**: Updates folder tree with new IDs
4. **Note Sharding**: Moves notes into sharded directory structure
5. **Task Migration**: Same as notes, but for tasks
6. **Media Hash Mapping**: Maps old hash-based media to new ordinal system
7. **Media Migration**: Moves media files into item attachment directories (notes/{id}/attachments/, tasks/{id}/attachments/)
8. **Content Reference Updates**: Updates media references in note/task content
9. **Verification**: Validates migration succeeded

## Time Estimates

Migration time depends on your data size:

| Data Size          | Estimated Time | Notes                      |
| ------------------ | -------------- | -------------------------- |
| < 100 notes        | 10-30 seconds  | Very quick, minimal media  |
| 100-1,000 notes    | 1-5 minutes    | Most users                 |
| 1,000-10,000 notes | 5-30 minutes   | Power users, lots of media |
| 10,000+ notes      | 30+ minutes    | Very large collections     |

**Factors affecting speed**:

- **Number of notes/tasks**: More items = longer migration
- **Media attachments**: Each image/file needs to be moved and renamed
- **Storage location**: Cloud-synced folders are slower than local storage
- **Disk speed**: SSD much faster than HDD

::: tip
Run migration with the storage directory on **local storage** (not cloud-synced) for best performance. You can move it back to cloud storage after migration completes.
:::

## What If Migration Fails?

### Common Issues and Solutions

#### Issue: "Storage directory not found"

**Solution**: Verify the path is correct. Use absolute paths:

```bash
# Correct
notecove-migrate --sd-path /Users/yourname/Documents/NoteCove

# Incorrect (relative path)
notecove-migrate --sd-path ../NoteCove
```

#### Issue: "SD_ID file missing"

**Solution**: Your storage directory may be corrupted or incomplete. Restore from backup.

#### Issue: "Permission denied"

**Solution**: Ensure you have write permissions:

```bash
# macOS/Linux
chmod -R u+w /path/to/storage-directory

# Windows: Run PowerShell as Administrator
```

#### Issue: Migration interrupted (power loss, crash)

**Solution**:

1. **Do NOT run migration again** on the partially-migrated directory
2. **Delete the partial migration**
3. **Restore from backup**
4. **Start over** with fresh migration

### Recovery Process

If migration fails:

1. **Stop immediately** - don't try to fix it manually
2. **Restore from backup**:

   ```bash
   # Remove broken SD
   rm -rf /path/to/storage-directory

   # Restore backup
   cp -R /path/to/backup /path/to/storage-directory
   ```

3. **Identify the problem** (check migration logs)
4. **Ask for help** in NoteCove community or GitHub issues
5. **Try again** after issue is resolved

## Verifying Migration Success

### Automatic Verification

The migration tool includes automatic verification:

```bash
notecove-migrate --sd-path /path/to/storage-directory --verify-only
```

This checks:

- [ ] All notes have sharded paths
- [ ] All tasks have sharded paths
- [ ] All IDs are Base32 format
- [ ] Media files use ordinal naming
- [ ] No broken media references
- [ ] Activity logs exist
- [ ] Deletion logs exist

### Manual Verification

1. **Check directory structure**:

   ```
   {SD}/
   ├── SD_ID                    ✓ New Base32 ID file
   ├── SD_VERSION               ✓ Should be "2"
   ├── notes/
   │   └── {first}/             ✓ Sharded (a/, b/, c/, ...)
   │       └── {second}/        ✓ Two-level sharding
   │           └── {noteId}/    ✓ Base32 IDs (lowercase)
   │               ├── logs/
   │               ├── snapshots/
   │               └── attachments/  ✓ Media files (if any)
   └── tasks/
       └── {first}/             ✓ Sharded structure
           └── {second}/
               └── {taskId}/
                   ├── logs/
                   ├── snapshots/
                   └── attachments/  ✓ Media files (if any)
   ```

2. **Check a sample note**:
   - Open NoteCove
   - Find a note with media attachments
   - Verify images display correctly
   - Edit the note and save
   - Verify no errors

3. **Check sync** (if using cloud storage):
   - Wait for cloud sync to complete
   - Open NoteCove on another device
   - Verify all notes appear
   - Verify media attachments work

4. **Check counts**:

   ```bash
   # Count notes before migration (from backup)
   find /path/to/backup/notes -type d -depth 1 | wc -l

   # Count notes after migration
   find /path/to/migrated/notes -type d -depth 3 | wc -l

   # Numbers should match
   ```

### Common Verification Failures

| Issue              | Symptoms                        | Solution                                  |
| ------------------ | ------------------------------- | ----------------------------------------- |
| Missing notes      | Note count doesn't match        | Restore from backup, re-run migration     |
| Broken images      | Media doesn't display           | Check media references were updated       |
| Sync fails         | Other devices don't see changes | Check SD_ID matches across devices        |
| Performance issues | Slow loading                    | Verify sharding (should be 2 levels deep) |

## Post-Migration Steps

### 1. Cloud Sync

If using cloud storage:

1. **Wait for initial upload** (may take hours for large collections)
2. **Monitor cloud sync status** (iCloud, Dropbox, etc.)
3. **Verify files appear** in cloud web interface
4. **Don't touch files** during sync (can cause conflicts)

### 2. Upgrading Other Devices

::: warning
Wait for cloud sync to complete before upgrading other devices!
:::

For each additional device:

1. **Close NoteCove** (old version)
2. **Wait for cloud download** to complete
3. **Verify SD_VERSION is "2"** in the synced directory
4. **Install NoteCove v0.3.0+** (new version)
5. **Open and verify** notes appear correctly

### 3. Cleanup

After 30 days of successful use:

- **Delete backups** (optional, but frees space)
- **Remove old migration logs** (in SD root directory)
- **Archive old NoteCove installer** (if needed for recovery)

## Troubleshooting

### Migration Taking Too Long

- **Check disk usage**: Is disk full or nearly full?
- **Disable cloud sync temporarily**: Let migration finish on local disk
- **Close other applications**: Free up system resources
- **Check migration logs**: Look for errors or warnings

### Cloud Sync Issues After Migration

- **Conflict files**: Delete `.conflicted` files, keep newest version
- **Partial sync**: Force re-sync from device that ran migration
- **Performance**: Cloud providers may throttle large uploads

### Notes Missing After Migration

- **Check backup**: Verify backup has all notes
- **Check logs**: Migration tool logs which notes were processed
- **Search by ID**: Use old note IDs to find renamed notes
- **Restore and retry**: If notes truly missing, restore from backup

## FAQ

### Can I migrate just some notes?

No, migration is all-or-nothing for a storage directory. You can't selectively migrate certain notes.

### Can I undo a migration?

No, migration is one-way. Restore from backup if you need to go back.

### Do I need to migrate multiple storage directories?

Yes, each storage directory must be migrated separately if you use multiple SDs.

### Will my notes be readable during migration?

No, don't open NoteCove while migration is running. The storage directory will be in an inconsistent state.

### Can I run migration on multiple computers simultaneously?

**Never!** Run migration on ONE device only. Other devices should just upgrade after cloud sync completes.

### What happens to my edit history?

All CRDT history is preserved. Migration doesn't lose any document history.

### Will collaborators need to migrate?

Yes, all instances sharing a storage directory must upgrade to the new format. Coordinate with collaborators to migrate together.

## Getting Help

If you encounter issues:

1. **Check logs**: Migration tool outputs detailed logs
2. **Search documentation**: Common issues documented here
3. **Ask community**: [NoteCove Community Forum](https://github.com/notecove/notecove/discussions)
4. **File issue**: [GitHub Issues](https://github.com/notecove/notecove/issues)

When asking for help, include:

- Migration command you ran
- Error messages (full output)
- Storage directory size (number of notes, tasks, media files)
- Operating system and version
- NoteCove version (old and new)

## Related Documentation

- [Storage Architecture](/architecture/storage-architecture)
- [Sync Coordination](/technical_documents/sync-coordination)
- [Backup and Recovery](/guide/backup-recovery)
- [Sync Configuration](/guide/sync-configuration)
