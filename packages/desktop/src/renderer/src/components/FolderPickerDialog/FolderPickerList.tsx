/**
 * FolderPickerList Component
 *
 * Standalone scrollable folder tree list (no dialog chrome).
 * Used inline by ImportDialog and internally by FolderPickerDialog.
 * Supports single-SD mode (one SD's folders) and multi-SD mode (all SDs).
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Collapse,
  Typography,
  Box,
} from '@mui/material';
import FolderIcon from '@mui/icons-material/Folder';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import StorageIcon from '@mui/icons-material/Storage';
import InboxIcon from '@mui/icons-material/Inbox';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

export interface FolderData {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

export interface SDFolders {
  sdId: string;
  sdName: string;
  folders: FolderData[];
}

interface FolderPickerListProps {
  folders: SDFolders[];
  /** Currently selected SD ID */
  selectedSdId?: string | undefined;
  /** Currently selected folder ID (null = "All Notes / No Folder") */
  selectedFolderId?: string | null;
  /** Called when the user clicks a folder or "All Notes" item */
  onSelect: (sdId: string, folderId: string | null) => void;
  /** Folder IDs that cannot be selected (e.g. current location) */
  disabledFolderIds?: string[];
  /** Max height for the scrollable list (default: 400px) */
  maxHeight?: number | string;
}

export const FolderPickerList: React.FC<FolderPickerListProps> = ({
  folders,
  selectedSdId,
  selectedFolderId,
  onSelect,
  disabledFolderIds = [],
  maxHeight = 400,
}) => {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());

  const isMultiSd = folders.length > 1;

  // Expand all folders with children (and SD headers in multi-SD mode) on mount/folders change
  useEffect(() => {
    const expanded = new Set<string>();
    for (const sd of folders) {
      if (isMultiSd) {
        expanded.add(`sd:${sd.sdId}`);
      }
      for (const folder of sd.folders) {
        if (sd.folders.some((f) => f.parentId === folder.id)) {
          expanded.add(folder.id);
        }
      }
    }
    setExpandedFolders(expanded);
  }, [folders, isMultiSd]);

  const handleSelect = useCallback(
    (sdId: string, folderId: string | null) => {
      if (folderId && disabledFolderIds.includes(folderId)) return;
      onSelect(sdId, folderId);
    },
    [disabledFolderIds, onSelect]
  );

  const handleToggleExpand = useCallback((nodeId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }, []);

  const getRootFolders = (sdFolders: FolderData[]): FolderData[] =>
    sdFolders.filter((f) => f.parentId === null).sort((a, b) => a.order - b.order);

  const getChildFolders = (sdFolders: FolderData[], parentId: string): FolderData[] =>
    sdFolders.filter((f) => f.parentId === parentId).sort((a, b) => a.order - b.order);

  const hasChildren = (sdFolders: FolderData[], folderId: string): boolean =>
    sdFolders.some((f) => f.parentId === folderId);

  const renderFolder = (
    folder: FolderData,
    sdFolders: FolderData[],
    depth: number
  ): React.ReactNode => {
    const isSelected = selectedSdId === folder.sdId && selectedFolderId === folder.id;
    const isExpanded = expandedFolders.has(folder.id);
    const hasChildFolders = hasChildren(sdFolders, folder.id);
    const isDisabled = disabledFolderIds.includes(folder.id);
    const children = getChildFolders(sdFolders, folder.id);

    return (
      <React.Fragment key={folder.id}>
        <ListItemButton
          role="treeitem"
          aria-selected={isSelected}
          aria-disabled={isDisabled}
          selected={isSelected}
          disabled={isDisabled}
          onClick={() => handleSelect(folder.sdId, folder.id)}
          sx={{ pl: 2 + depth * 2, py: 0.5, minHeight: 32 }}
        >
          {hasChildFolders ? (
            <Box
              component="span"
              onClick={(e) => handleToggleExpand(folder.id, e)}
              sx={{ display: 'flex', alignItems: 'center', mr: 0.5, cursor: 'pointer' }}
            >
              {isExpanded ? (
                <ExpandMoreIcon fontSize="small" />
              ) : (
                <ChevronRightIcon fontSize="small" />
              )}
            </Box>
          ) : (
            <Box sx={{ width: 24, mr: 0.5 }} />
          )}
          <ListItemIcon sx={{ minWidth: 28 }}>
            {isExpanded && hasChildFolders ? (
              <FolderOpenIcon fontSize="small" />
            ) : (
              <FolderIcon fontSize="small" />
            )}
          </ListItemIcon>
          <ListItemText primary={folder.name} slotProps={{ primary: { variant: 'body2' } }} />
        </ListItemButton>
        {hasChildFolders && (
          <Collapse in={isExpanded} timeout="auto" unmountOnExit>
            {children.map((child) => renderFolder(child, sdFolders, depth + 1))}
          </Collapse>
        )}
      </React.Fragment>
    );
  };

  const renderAllNotesItem = (sdId: string, depth: number): React.ReactNode => {
    const isSelected = selectedSdId === sdId && selectedFolderId === null;

    return (
      <ListItemButton
        key={`all-notes:${sdId}`}
        role="treeitem"
        aria-selected={isSelected}
        selected={isSelected}
        onClick={() => handleSelect(sdId, null)}
        sx={{ pl: 2 + depth * 2, py: 0.5, minHeight: 32 }}
      >
        <Box sx={{ width: 24, mr: 0.5 }} />
        <ListItemIcon sx={{ minWidth: 28 }}>
          <InboxIcon fontSize="small" />
        </ListItemIcon>
        <ListItemText
          primary="All Notes (No Folder)"
          slotProps={{ primary: { variant: 'body2' } }}
        />
      </ListItemButton>
    );
  };

  const renderSDFolders = (sd: SDFolders, depth: number): React.ReactNode => {
    const rootFolders = getRootFolders(sd.folders);
    return (
      <React.Fragment key={sd.sdId}>
        {renderAllNotesItem(sd.sdId, depth)}
        {rootFolders.map((folder) => renderFolder(folder, sd.folders, depth))}
      </React.Fragment>
    );
  };

  return (
    <List role="tree" dense sx={{ maxHeight, overflow: 'auto', py: 1 }}>
      {isMultiSd
        ? folders.map((sd) => {
            const isExpanded = expandedFolders.has(`sd:${sd.sdId}`);
            return (
              <React.Fragment key={sd.sdId}>
                <ListItemButton
                  onClick={(e) => handleToggleExpand(`sd:${sd.sdId}`, e)}
                  sx={{ py: 0.5, minHeight: 36 }}
                >
                  <Box component="span" sx={{ display: 'flex', alignItems: 'center', mr: 0.5 }}>
                    {isExpanded ? (
                      <ExpandMoreIcon fontSize="small" />
                    ) : (
                      <ChevronRightIcon fontSize="small" />
                    )}
                  </Box>
                  <ListItemIcon sx={{ minWidth: 28 }}>
                    <StorageIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Typography
                        variant="body2"
                        sx={{
                          fontWeight: 'bold',
                        }}
                      >
                        {sd.sdName}
                      </Typography>
                    }
                  />
                </ListItemButton>
                <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                  {renderSDFolders(sd, 1)}
                </Collapse>
              </React.Fragment>
            );
          })
        : folders.map((sd) => renderSDFolders(sd, 0))}
    </List>
  );
};
