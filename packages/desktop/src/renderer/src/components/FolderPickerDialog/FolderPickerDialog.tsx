/**
 * FolderPickerDialog Component
 *
 * Reusable dialog that shows a tree view of folders for selection.
 * Used by "Move to..." and "Duplicate to..." features.
 * Supports single-SD mode (one SD's folders) and multi-SD mode (all SDs).
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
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

interface FolderData {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

interface SDFolders {
  sdId: string;
  sdName: string;
  folders: FolderData[];
}

export interface FolderPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (sdId: string, folderId: string | null) => void;
  title: string;
  confirmLabel: string;
  folders: SDFolders[];
  preSelectedSdId?: string;
  preSelectedFolderId?: string | null;
  /** Folder IDs that cannot be selected (e.g., current location) */
  disabledFolderIds?: string[];
}

/** Selection state: SD ID + folder ID (null = "All Notes") */
interface Selection {
  sdId: string;
  folderId: string | null;
}

export const FolderPickerDialog: React.FC<FolderPickerDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  confirmLabel,
  folders,
  preSelectedSdId,
  preSelectedFolderId,
  disabledFolderIds = [],
}) => {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());

  const isMultiSd = folders.length > 1;

  // Initialize selection and expanded state when dialog opens
  useEffect(() => {
    if (open) {
      // Set pre-selection
      if (preSelectedSdId !== undefined) {
        setSelection({
          sdId: preSelectedSdId,
          folderId: preSelectedFolderId ?? null,
        });
      } else {
        setSelection(null);
      }

      // Expand all folders by default for discoverability
      const expanded = new Set<string>();
      for (const sd of folders) {
        // Expand SD headers in multi-SD mode
        if (isMultiSd) {
          expanded.add(`sd:${sd.sdId}`);
        }
        // Expand all folders that have children
        for (const folder of sd.folders) {
          if (sd.folders.some((f) => f.parentId === folder.id)) {
            expanded.add(folder.id);
          }
        }
      }
      setExpandedFolders(expanded);
    }
  }, [open, preSelectedSdId, preSelectedFolderId, folders, isMultiSd]);

  const handleSelect = useCallback(
    (sdId: string, folderId: string | null) => {
      // Don't allow selecting disabled folders
      if (folderId && disabledFolderIds.includes(folderId)) return;
      setSelection({ sdId, folderId });
    },
    [disabledFolderIds]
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

  const handleConfirm = useCallback(() => {
    if (selection) {
      onConfirm(selection.sdId, selection.folderId);
    }
  }, [selection, onConfirm]);

  // Check if selection matches the pre-selected (source) location
  const isSelectionSameAsSource =
    preSelectedSdId !== undefined &&
    selection !== null &&
    selection.sdId === preSelectedSdId &&
    selection.folderId === preSelectedFolderId;

  /** Get root-level folders for an SD (parentId === null), sorted by order */
  const getRootFolders = (sdFolders: FolderData[]): FolderData[] => {
    return sdFolders.filter((f) => f.parentId === null).sort((a, b) => a.order - b.order);
  };

  /** Get child folders for a parent, sorted by order */
  const getChildFolders = (sdFolders: FolderData[], parentId: string): FolderData[] => {
    return sdFolders.filter((f) => f.parentId === parentId).sort((a, b) => a.order - b.order);
  };

  /** Check if a folder has children */
  const hasChildren = (sdFolders: FolderData[], folderId: string): boolean => {
    return sdFolders.some((f) => f.parentId === folderId);
  };

  /** Render a single folder item and its children recursively */
  const renderFolder = (
    folder: FolderData,
    sdFolders: FolderData[],
    depth: number
  ): React.ReactNode => {
    const isSelected = selection?.sdId === folder.sdId && selection?.folderId === folder.id;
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
          sx={{
            pl: 2 + depth * 2,
            py: 0.5,
            minHeight: 32,
          }}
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
          <ListItemText primary={folder.name} primaryTypographyProps={{ variant: 'body2' }} />
        </ListItemButton>
        {hasChildFolders && (
          <Collapse in={isExpanded} timeout="auto" unmountOnExit>
            {children.map((child) => renderFolder(child, sdFolders, depth + 1))}
          </Collapse>
        )}
      </React.Fragment>
    );
  };

  /** Render the "All Notes (No Folder)" item for an SD */
  const renderAllNotesItem = (sdId: string, depth: number): React.ReactNode => {
    const isSelected = selection?.sdId === sdId && selection?.folderId === null;

    return (
      <ListItemButton
        key={`all-notes:${sdId}`}
        role="treeitem"
        aria-selected={isSelected}
        selected={isSelected}
        onClick={() => handleSelect(sdId, null)}
        sx={{
          pl: 2 + depth * 2,
          py: 0.5,
          minHeight: 32,
        }}
      >
        <Box sx={{ width: 24, mr: 0.5 }} />
        <ListItemIcon sx={{ minWidth: 28 }}>
          <InboxIcon fontSize="small" />
        </ListItemIcon>
        <ListItemText
          primary="All Notes (No Folder)"
          primaryTypographyProps={{ variant: 'body2' }}
        />
      </ListItemButton>
    );
  };

  /** Render a single SD's folder tree */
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
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent sx={{ p: 0 }}>
        <List
          role="tree"
          dense
          sx={{
            maxHeight: 400,
            overflow: 'auto',
            py: 1,
          }}
        >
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
                          <Typography variant="body2" fontWeight="bold">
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
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          disabled={!selection || isSelectionSameAsSource}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
