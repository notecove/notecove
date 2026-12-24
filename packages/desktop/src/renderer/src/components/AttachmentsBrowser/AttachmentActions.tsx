/**
 * Per-item actions for the Attachments Browser: open in the default app, jump to the
 * owning note/task, and export. Deliberately no "reveal in folder" (the storage
 * directory structure stays opaque) and no delete (this window is read-only).
 */

import React, { useState } from 'react';
import { Box, IconButton, Snackbar, Tooltip } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import type { AttachmentBrowseItem } from '@notecove/shared';

const NOT_AVAILABLE = 'File not available on this device';

/** Resolve the on-disk path of a non-image attachment (null if the file isn't present). */
function resolveFilePath(item: AttachmentBrowseItem): Promise<string | null> {
  const api = window.electronAPI;
  const itemType = item.ownerType ?? 'note';
  const getPath =
    item.type === 'pdf'
      ? api.attachment.getPdfPath
      : item.type === 'video'
        ? api.attachment.getVideoPath
        : api.attachment.getFilePath;
  return getPath(itemType, item.itemId ?? '', item.sdId, item.id);
}

/** @returns false when the file could not be found locally */
async function openAttachment(item: AttachmentBrowseItem): Promise<boolean> {
  const api = window.electronAPI;
  if (item.type === 'image') {
    if (item.itemId) {
      const getMediaPath =
        item.ownerType === 'task' ? api.media.getPathForTask : api.media.getPathForNote;
      const mediaPath = await getMediaPath(item.sdId, item.itemId, item.id, item.mimeType);
      if (mediaPath) {
        await api.shell.openPath(mediaPath);
        return true;
      }
    }
    // Legacy images are only known to the old image APIs
    await api.image.openExternal(item.sdId, item.id);
    return true;
  }
  if (!item.itemId) return true;
  const filePath = await resolveFilePath(item);
  if (!filePath) {
    console.warn('[AttachmentsBrowser] Attachment file not found:', item.id);
    return false;
  }
  await api.shell.openPath(filePath);
  return true;
}

/** @returns false when the file could not be found locally */
async function exportAttachment(item: AttachmentBrowseItem): Promise<boolean> {
  const api = window.electronAPI;
  if (item.type === 'image') {
    if (item.itemId) {
      try {
        await api.attachmentBrowser.exportImage(item.id);
        return true;
      } catch {
        // No media file for this image: fall through to the legacy `images` path
      }
    }
    await api.image.saveAs(item.sdId, item.id);
    return true;
  }
  if (!item.itemId) return true;
  // The export handlers return false for both "cancelled" and "missing", so check first
  if (!(await resolveFilePath(item))) {
    console.warn('[AttachmentsBrowser] Attachment file not found:', item.id);
    return false;
  }
  const itemType = item.ownerType ?? 'note';
  const doExport =
    item.type === 'pdf'
      ? api.attachment.exportPdf
      : item.type === 'video'
        ? api.attachment.exportVideo
        : api.attachment.exportFile;
  await doExport(itemType, item.itemId, item.sdId, item.id);
  return true;
}

function run(label: string, action: () => Promise<unknown>, onMissing?: () => void): void {
  action()
    .then((found) => {
      if (found === false) onMissing?.();
    })
    .catch((err: unknown) => {
      console.error(`[AttachmentsBrowser] ${label} failed:`, err);
    });
}

export const AttachmentActions: React.FC<{ item: AttachmentBrowseItem }> = ({ item }) => {
  const [notice, setNotice] = useState<string | null>(null);
  const notifyMissing = (): void => {
    setNotice(NOT_AVAILABLE);
  };
  const hasOwner = item.itemId !== null && item.ownerType !== null;
  // Non-image attachments are addressed through their owner
  const canAccessFile = item.type === 'image' || item.itemId !== null;

  const button = (
    label: string,
    icon: React.ReactNode,
    disabled: boolean,
    onClick: () => void
  ): React.ReactNode => (
    <Tooltip title={label}>
      {/* span keeps the tooltip working while the button is disabled */}
      <span>
        <IconButton size="small" aria-label={label} disabled={disabled} onClick={onClick}>
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );

  return (
    <Box sx={{ display: 'flex', flexShrink: 0 }}>
      {button('Open', <OpenInNewIcon fontSize="small" />, !canAccessFile, () => {
        run('Open', () => openAttachment(item), notifyMissing);
      })}
      {button('Show owner', <DescriptionOutlinedIcon fontSize="small" />, !hasOwner, () => {
        const ownerId = item.itemId;
        if (ownerId) {
          run('Show owner', () => window.electronAPI.attachmentBrowser.openOwner(ownerId));
        }
      })}
      {button('Export', <FileDownloadOutlinedIcon fontSize="small" />, !canAccessFile, () => {
        run('Export', () => exportAttachment(item), notifyMissing);
      })}
      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => {
          setNotice(null);
        }}
        message={notice}
      />
    </Box>
  );
};
