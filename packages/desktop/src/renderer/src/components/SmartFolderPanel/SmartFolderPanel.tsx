/**
 * Smart Folders Panel Component
 *
 * Collapsible section in the FolderPanel that lists all smart folders.
 * Clicking a smart folder navigates to its filtered results view.
 */

import React, { useState, useCallback, useRef } from 'react';
import {
  Box,
  Typography,
  List,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  ListItemButton,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  ChevronRight as ChevronRightIcon,
  Add as AddIcon,
  Folder as FolderIcon,
  Star as StarIcon,
  Flag as FlagIcon,
  AccessTime as AccessTimeIcon,
  Archive as ArchiveIcon,
  Inbox as InboxIcon,
  LocalOffer as LocalOfferIcon,
  Bookmark as BookmarkIcon,
  Bolt as BoltIcon,
  FilterAlt as FilterAltIcon,
} from '@mui/icons-material';
import { useSmartFolders } from '../../hooks/useSmartFolders';
import { DraggableSmartFolderItem } from './DraggableSmartFolderItem';

const ICON_MAP: Record<string, React.ElementType> = {
  folder: FolderIcon,
  star: StarIcon,
  flag: FlagIcon,
  clock: AccessTimeIcon,
  archive: ArchiveIcon,
  inbox: InboxIcon,
  tag: LocalOfferIcon,
  bookmark: BookmarkIcon,
  lightning: BoltIcon,
  filter: FilterAltIcon,
};

interface SmartFolderPanelProps {
  activeSdId: string | undefined;
  selectedFolderId: string | null;
  onFolderSelect: (folderId: string | null) => void;
  onCreateClick: () => void;
  onEditClick: (smartFolderId: string) => void;
  /** Whether the section is collapsed (controlled by parent Panel) */
  collapsed: boolean;
  /** Toggle collapse state (calls parent to collapse/expand the Panel) */
  onToggleCollapse: () => void;
}

export const SmartFolderPanel: React.FC<SmartFolderPanelProps> = ({
  activeSdId,
  selectedFolderId,
  onFolderSelect,
  onCreateClick,
  onEditClick,
  collapsed,
  onToggleCollapse,
}) => {
  const { smartFolders, loading } = useSmartFolders(activeSdId, true);

  // Context menu state
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [menuFolderName, setMenuFolderName] = useState<string>('');

  // Delete confirmation dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);
  const [deleteFolderName, setDeleteFolderName] = useState<string>('');

  // Reorder state: optimistic local ordering during drag
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const localOrderRef = useRef<string[] | null>(null);

  const handleToggle = () => {
    onToggleCollapse();
  };

  const handleMenuOpen = (
    event: React.MouseEvent<HTMLElement>,
    folderId: string,
    folderName: string
  ) => {
    event.stopPropagation();
    setMenuAnchor(event.currentTarget);
    setMenuFolderId(folderId);
    setMenuFolderName(folderName);
  };

  const handleMenuClose = () => {
    setMenuAnchor(null);
    setMenuFolderId(null);
    setMenuFolderName('');
  };

  const handleEdit = () => {
    if (menuFolderId) {
      onEditClick(menuFolderId);
    }
    handleMenuClose();
  };

  const handleDuplicate = async () => {
    if (menuFolderId && activeSdId) {
      try {
        await window.electronAPI.smartFolder.duplicate(menuFolderId, activeSdId);
      } catch (error) {
        console.error('[SmartFolderPanel] Failed to duplicate smart folder:', error);
      }
    }
    handleMenuClose();
  };

  const handleDeleteClick = () => {
    setDeleteFolderId(menuFolderId);
    setDeleteFolderName(menuFolderName);
    setDeleteDialogOpen(true);
    handleMenuClose();
  };

  const handleDeleteConfirm = async () => {
    if (deleteFolderId && activeSdId) {
      try {
        await window.electronAPI.smartFolder.delete(deleteFolderId, activeSdId);
        // If the deleted folder was selected, deselect
        if (selectedFolderId === `smart-folder:${deleteFolderId}`) {
          onFolderSelect(null);
        }
      } catch (error) {
        console.error('[SmartFolderPanel] Failed to delete smart folder:', error);
      }
    }
    setDeleteDialogOpen(false);
    setDeleteFolderId(null);
    setDeleteFolderName('');
  };

  const handleDeleteCancel = () => {
    setDeleteDialogOpen(false);
    setDeleteFolderId(null);
    setDeleteFolderName('');
  };

  // Apply local reorder if active
  const displayFolders =
    localOrder !== null
      ? localOrder
          .map((id) => smartFolders.find((sf) => sf.id === id))
          .filter((sf): sf is (typeof smartFolders)[number] => sf !== undefined)
      : smartFolders;

  const handleReorder = useCallback(
    (dragId: string, hoverId: string) => {
      const order = localOrderRef.current ?? smartFolders.map((sf) => sf.id);
      const dragIndex = order.indexOf(dragId);
      const hoverIndex = order.indexOf(hoverId);
      if (dragIndex === -1 || hoverIndex === -1 || dragIndex === hoverIndex) return;
      const newOrder = [...order];
      newOrder.splice(dragIndex, 1);
      newOrder.splice(hoverIndex, 0, dragId);
      localOrderRef.current = newOrder; // sync: readable by handleReorderEnd immediately
      setLocalOrder(newOrder);
    },
    [smartFolders]
  );

  const handleReorderEnd = useCallback(async () => {
    const order = localOrderRef.current;
    if (!order || !activeSdId) return;
    localOrderRef.current = null;

    try {
      await window.electronAPI.smartFolder.reorder(activeSdId, order);
    } catch (error) {
      console.error('[SmartFolderPanel] Failed to reorder smart folders:', error);
    } finally {
      setLocalOrder(null);
    }
  }, [activeSdId]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Section Header - fixed height, always visible */}
      {/* Buttons are siblings, not children, of the toggle: nested interactive controls are
          not accessible (WCAG 4.1.2) */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flex: '0 0 auto',
          pr: 2,
          '&:hover': {
            backgroundColor: 'action.hover',
          },
        }}
      >
        <ListItemButton
          aria-expanded={!collapsed}
          onClick={handleToggle}
          sx={{
            py: 0.5,
            px: 2,
            flex: 1,
            '&:hover': {
              backgroundColor: 'transparent',
            },
          }}
        >
          <ListItemIcon sx={{ minWidth: 28 }}>
            {!collapsed ? (
              <ExpandMoreIcon sx={{ fontSize: 18 }} />
            ) : (
              <ChevronRightIcon sx={{ fontSize: 18 }} />
            )}
          </ListItemIcon>
          <ListItemText
            primary="Smart Folders"
            slotProps={{
              primary: {
                component: 'span',
                variant: 'subtitle2',
                sx: { fontWeight: 600 },
              },
            }}
          />
          {smartFolders.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                mr: 1,
              }}
            >
              {smartFolders.length}
            </Typography>
          )}
        </ListItemButton>
        <IconButton
          size="small"
          onClick={() => {
            onCreateClick();
          }}
          title="Create smart folder"
          sx={{ p: 0.5 }}
        >
          <AddIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      {/* Smart Folders List - scrollable content, hidden when panel is collapsed */}
      <Box sx={{ flex: 1, overflow: 'auto', display: collapsed ? 'none' : undefined }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={20} />
          </Box>
        ) : smartFolders.length === 0 ? (
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                fontSize: '0.8rem',
              }}
            >
              No smart folders yet
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding sx={{ pb: 1 }}>
            {displayFolders.map((sf, i) => {
              const IconComponent = ICON_MAP[sf.icon] || FilterAltIcon;
              const isSelected = selectedFolderId === `smart-folder:${sf.id}`;

              return (
                <DraggableSmartFolderItem
                  key={sf.id}
                  folder={sf}
                  index={i}
                  isSelected={isSelected}
                  iconComponent={IconComponent}
                  onClick={() => onFolderSelect(`smart-folder:${sf.id}`)}
                  onMenuOpen={(e) => handleMenuOpen(e, sf.id, sf.name)}
                  onReorder={handleReorder}
                  onReorderEnd={() => void handleReorderEnd()}
                />
              );
            })}
          </List>
        )}
      </Box>

      {/* Context Menu */}
      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={handleMenuClose}>
        <MenuItem onClick={handleEdit}>Edit</MenuItem>
        <MenuItem onClick={() => void handleDuplicate()}>Duplicate</MenuItem>
        <MenuItem onClick={handleDeleteClick}>Delete</MenuItem>
      </Menu>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onClose={handleDeleteCancel} maxWidth="xs" fullWidth>
        <DialogTitle>Delete Smart Folder</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete &ldquo;{deleteFolderName}&rdquo;? This cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDeleteCancel}>Cancel</Button>
          <Button onClick={() => void handleDeleteConfirm()} color="error">
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
