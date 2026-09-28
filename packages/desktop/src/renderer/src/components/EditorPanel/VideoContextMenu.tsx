import React, { useState, useEffect, useCallback } from 'react';
import { Menu, MenuItem, ListItemIcon, ListItemText, Divider } from '@mui/material';
import SaveAltIcon from '@mui/icons-material/SaveAlt';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SettingsIcon from '@mui/icons-material/Settings';
import DeleteIcon from '@mui/icons-material/Delete';
import type { VideoNodeAttrs } from './extensions/Video';
import { VideoPropertiesDialog } from './VideoPropertiesDialog';

const VIDEO_CONTEXT_MENU_OPEN_EVENT = 'notecove:video-context-menu:open';

interface VideoContextMenuOpenEvent {
  mouseX: number;
  mouseY: number;
  attrs: VideoNodeAttrs;
  itemType: 'note' | 'task';
  itemId: string;
  onUpdateAttrs: (attrs: Partial<VideoNodeAttrs>) => void;
  onDelete: () => void;
}

export function openVideoContextMenu(data: VideoContextMenuOpenEvent): void {
  window.dispatchEvent(new CustomEvent(VIDEO_CONTEXT_MENU_OPEN_EVENT, { detail: data }));
}

export function VideoContextMenu(): React.JSX.Element {
  const [anchorPosition, setAnchorPosition] = useState<{ top: number; left: number } | null>(null);
  const [currentData, setCurrentData] = useState<VideoContextMenuOpenEvent | null>(null);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [propertiesData, setPropertiesData] = useState<VideoContextMenuOpenEvent | null>(null);

  useEffect(() => {
    const handleOpen = (e: Event): void => {
      const { detail } = e as CustomEvent<VideoContextMenuOpenEvent>;
      setAnchorPosition({ top: detail.mouseY, left: detail.mouseX });
      setCurrentData(detail);
    };
    window.addEventListener(VIDEO_CONTEXT_MENU_OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(VIDEO_CONTEXT_MENU_OPEN_EVENT, handleOpen);
  }, []);

  const handleClose = useCallback(() => {
    setAnchorPosition(null);
    setCurrentData(null);
  }, []);

  const handleExport = useCallback(async () => {
    if (!currentData) return;
    const { attrs, itemType, itemId } = currentData;
    if (!attrs.attachmentId || !attrs.sdId) return;
    try {
      await window.electronAPI.attachment.exportVideo(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );
    } catch (error) {
      console.error('[VideoContextMenu] Export error:', error);
    }
    handleClose();
  }, [currentData, handleClose]);

  const handleOpenInViewer = useCallback(async () => {
    if (!currentData) return;
    const { attrs, itemType, itemId } = currentData;
    if (!attrs.attachmentId || !attrs.sdId) return;
    try {
      const videoPath = await window.electronAPI.attachment.getVideoPath(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );
      if (!videoPath) {
        window.alert('Could not open video: file not found on disk.');
      } else {
        const err = await window.electronAPI.shell.openPath(videoPath);
        if (err) {
          window.alert(`Could not open video: ${err}`);
        }
      }
    } catch (error) {
      console.error('[VideoContextMenu] Open error:', error);
    }
    handleClose();
  }, [currentData, handleClose]);

  const handleEditProperties = useCallback(() => {
    if (!currentData) return;
    setPropertiesData(currentData);
    setPropertiesOpen(true);
    handleClose();
  }, [currentData, handleClose]);

  const handleDelete = useCallback(() => {
    if (!currentData) return;
    currentData.onDelete();
    handleClose();
  }, [currentData, handleClose]);

  const handlePropertiesClose = useCallback(() => {
    setPropertiesOpen(false);
    setPropertiesData(null);
  }, []);

  const handlePropertiesSave = useCallback(
    (attrs: Partial<VideoNodeAttrs>) => {
      if (!propertiesData) return;
      propertiesData.onUpdateAttrs(attrs);
      handlePropertiesClose();
    },
    [propertiesData, handlePropertiesClose]
  );

  return (
    <>
      <Menu
        open={Boolean(anchorPosition)}
        onClose={handleClose}
        anchorReference="anchorPosition"
        anchorPosition={anchorPosition ?? { top: 0, left: 0 }}
        slotProps={{ list: { 'aria-label': 'Video context menu' } }}
      >
        <MenuItem onClick={() => void handleExport()}>
          <ListItemIcon>
            <SaveAltIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Export Video...</ListItemText>
        </MenuItem>

        <MenuItem onClick={() => void handleOpenInViewer()}>
          <ListItemIcon>
            <OpenInNewIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Open in System Viewer</ListItemText>
        </MenuItem>

        <MenuItem onClick={handleEditProperties}>
          <ListItemIcon>
            <SettingsIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Edit Properties...</ListItemText>
        </MenuItem>

        <Divider />

        <MenuItem onClick={handleDelete}>
          <ListItemIcon>
            <DeleteIcon fontSize="small" color="error" />
          </ListItemIcon>
          <ListItemText slotProps={{ primary: { color: 'error' } }}>Delete Video</ListItemText>
        </MenuItem>
      </Menu>

      {propertiesData && (
        <VideoPropertiesDialog
          open={propertiesOpen}
          onClose={handlePropertiesClose}
          onSave={handlePropertiesSave}
          attrs={propertiesData.attrs}
        />
      )}
    </>
  );
}
