---
title: 'Keeping Your Data Available Offline'
order: 8
---

NoteCove stores all of your notes directly on your Mac as files — there are no proprietary servers. This means your data is always under your control. However, if your NoteCove Storage Directory lives inside a cloud-synced folder (iCloud Drive, Google Drive, Dropbox, or OneDrive), you need to be aware of **file eviction**: the cloud provider may silently remove local copies of your files and keep them in the cloud only.

When evicted files are cloud-only, NoteCove cannot read them — this breaks sync and prevents you from opening those notes.

## Why this happens

Cloud providers offer a "Smart Sync" or "Optimize Storage" mode to save local disk space. In these modes, files that haven't been accessed recently are uploaded to the cloud and the local copy is replaced with a tiny placeholder. The file looks like it is still there, but NoteCove (and any other app) gets an error when it tries to read it.

## NoteCove's detection

When you open or add a Storage Directory, NoteCove checks whether it is inside a cloud-synced folder. If it is:

- **iCloud Drive with Optimize Mac Storage enabled** — NoteCove shows an urgent dialog, because eviction is actively occurring and files may already be inaccessible.
- **Other providers or iCloud without Optimize** — NoteCove shows a gentle banner at the top of the window with options to fix the issue.

The warning is shown again after 7 days if the Storage Directory is still inside a cloud folder.

## Fixing the issue per provider

### iCloud Drive

Click **Keep Downloaded** in the NoteCove dialog. NoteCove will:

1. Trigger an immediate download of any evicted files (`brctl download`).
2. Mark the Storage Directory as "always keep local" (`com.apple.fileprovider.pinning`), so iCloud will not evict it in the future.

You can also check **System Settings → Apple ID → iCloud → iCloud Drive** and make sure "Optimize Mac Storage" is turned off to prevent eviction globally.

### Google Drive

Click **Keep Downloaded** in the NoteCove banner. NoteCove will set the `com.google.drivefs.pinned` extended attribute on your Storage Directory, which tells Google Drive to always keep those files local.

Alternatively, in Google Drive for Desktop preferences, switch to **Mirror files** mode to keep your entire Drive local.

### Dropbox

Click **Show Instructions** in the NoteCove banner. Then:

1. Open the Dropbox app in your menu bar.
2. Navigate to your NoteCove folder.
3. Right-click → **Make available offline**.

This marks the folder for local persistence in Dropbox.

### OneDrive

Click **Show Instructions** in the NoteCove banner. Then:

1. Open OneDrive in your menu bar or Finder sidebar.
2. Navigate to your NoteCove folder.
3. Right-click → **Always keep on this device**.

## Recommended: move your Storage Directory out of cloud folders

If you use cloud sync for sharing NoteCove between Macs (see [Sync Configuration](./sync-configuration)), we recommend keeping the Storage Directory in the cloud folder — but following the pinning steps above so files are always local.

If you do not need cloud sync, consider moving your Storage Directory to a local folder such as `~/NoteCove` to avoid this problem entirely. Use **Settings → Storage Directories → Move** to relocate it safely.
