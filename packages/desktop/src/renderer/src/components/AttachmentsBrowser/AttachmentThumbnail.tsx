/**
 * Lazily-loaded attachment thumbnail.
 *
 * The thumbnail is only requested once the element scrolls into view, so opening
 * the browser on a large library does not fire hundreds of IPC calls at once.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import ImageIcon from '@mui/icons-material/Image';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import VideocamIcon from '@mui/icons-material/Videocam';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import type { AttachmentBrowseItem } from '@notecove/shared';

export function AttachmentTypeIcon({
  type,
}: {
  type: AttachmentBrowseItem['type'];
}): React.ReactElement {
  switch (type) {
    case 'image':
      return <ImageIcon fontSize="inherit" />;
    case 'pdf':
      return <PictureAsPdfIcon fontSize="inherit" />;
    case 'video':
      return <VideocamIcon fontSize="inherit" />;
    default:
      return <InsertDriveFileIcon fontSize="inherit" />;
  }
}

async function loadThumbnail(item: AttachmentBrowseItem): Promise<string | null> {
  const api = window.electronAPI;
  switch (item.type) {
    case 'image': {
      // Media-stored (Phase 12) images get a downscaled, cached thumbnail from main.
      // Legacy images live in the `images` table (the call rejects) and only the old
      // image APIs can read them.
      if (item.itemId) {
        try {
          return await api.attachmentBrowser.getImageThumbnail(item.id);
        } catch {
          // fall through to the legacy path
        }
      }
      return (
        (await api.thumbnail.getDataUrl(item.sdId, item.id)) ??
        (await api.image.getDataUrl(item.sdId, item.id))
      );
    }
    case 'pdf':
      return item.itemId
        ? api.attachment.getThumbnailDataUrl(
            item.ownerType ?? 'note',
            item.itemId,
            item.sdId,
            item.id
          )
        : null;
    case 'video':
      return item.itemId
        ? api.attachment.getVideoThumbnailDataUrl(
            item.ownerType ?? 'note',
            item.itemId,
            item.sdId,
            item.id
          )
        : null;
    default:
      return null;
  }
}

interface AttachmentThumbnailProps {
  item: AttachmentBrowseItem;
  /** Box height in px; width fills the parent. */
  height: number;
  width?: number;
}

export const AttachmentThumbnail: React.FC<AttachmentThumbnailProps> = ({
  item,
  height,
  width,
}) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const requested = useRef(false);

  // Become visible when scrolled into view (or immediately without IntersectionObserver)
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!visible || requested.current) return;
    requested.current = true;
    let cancelled = false;
    loadThumbnail(item)
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch((err: unknown) => {
        console.error('[AttachmentsBrowser] Failed to load thumbnail:', err);
      });
    return () => {
      cancelled = true;
      requested.current = false;
    };
  }, [visible, item]);

  return (
    <Box
      ref={boxRef}
      sx={{
        height,
        ...(width !== undefined ? { width, flexShrink: 0 } : {}),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        bgcolor: 'action.hover',
        borderRadius: 1,
        color: 'text.secondary',
        fontSize: Math.round(height / 2),
      }}
    >
      {src ? (
        <img
          src={src}
          alt={item.filename}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <AttachmentTypeIcon type={item.type} />
      )}
    </Box>
  );
};
